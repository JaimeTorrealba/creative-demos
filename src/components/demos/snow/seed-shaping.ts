import {
  acos,
  clamp,
  degrees,
  float,
  hash,
  max,
  mx_noise_float,
  select,
  smoothstep
} from 'three/tsl'
import type { Node, UniformNode } from 'three/webgpu'
import type { Vector3 } from 'three'
import { downwindDrop, skyExposure, upwindShelter } from './sky-lookup'
import type { SkyMap } from './sky-maps'
import type { SnowGrid } from './snow-grid'
import type { SnowfallSettings } from './snow-settings'

// How far upwind the shelter index looks, in nominal blob radii (~2 m at the default depth).
const UPWIND_REACH_PER_RADIUS = 8
// How far a cornice lip reaches out past its edge, and how much it swells, in blob radii.
const CORNICE_REACH = 1.3
const CORNICE_SWELL = 0.4

export interface ShapingContext {
  settings: SnowfallSettings
  grid: SnowGrid
  fallMap: SkyMap
  topMap: SkyMap
  windToward: UniformNode<'vec3', Vector3>
}

/** Snow holds on slopes below the angle of repose and slides off steeper ones. */
const slopeHold = (normalY: Node<'float'>, settings: SnowfallSettings) => {
  const slope = degrees(acos(clamp(normalY, -1, 1)))
  const halfBand = settings.slopeSoftness.mul(0.5)
  return float(1).sub(
    smoothstep(settings.maxSlope.sub(halfBand), settings.maxSlope.add(halfBand), slope)
  )
}

/** Bare patches: a low-frequency noise that knocks whole areas of blobs out. */
const patchCover = (position: Node<'vec3'>, settings: SnowfallSettings) =>
  clamp(mx_noise_float(position.mul(2.5)).mul(settings.patchiness.mul(1.6)).add(1), 0, 1)

/**
 * Wind redistribution as a size factor (Winstral 2002): behind an obstacle the wind slows
 * and drops its snow, on an exposed crest it strips it away. Noise swells ride on top.
 */
const windSwell = (position: Node<'vec3'>, context: ShapingContext) => {
  const { settings, grid, topMap, windToward } = context
  const reach = grid.uniforms.radius.mul(UPWIND_REACH_PER_RADIUS)
  const shelter = upwindShelter(position, topMap, windToward, reach)
  const lee = smoothstep(0.05, 0.6, shelter)
  const scour = smoothstep(0.05, 0.6, shelter.negate())
  const noise = mx_noise_float(position.div(settings.driftSize)).mul(settings.driftStrength)
  const swell = float(1)
    .add(noise)
    .add(lee.mul(settings.leeDrifts))
    .sub(scour.mul(settings.leeDrifts.mul(0.5)))
  return { swell: max(swell, 0.2), lee }
}

/**
 * A cornice: on a flat-ish top just upwind of a drop, the wind carries snow out over the
 * edge. Here that blob is pushed downwind past the edge and swollen, so the melted body
 * grows a lip hanging over the drop — still joined to the snow behind it.
 */
const corniceAmount = (
  position: Node<'vec3'>,
  skyNormal: Node<'vec3'>,
  lee: Node<'float'>,
  context: ShapingContext
) => {
  const { settings, grid, topMap, windToward } = context
  const radius = grid.uniforms.radius
  const drop = downwindDrop(position, topMap, windToward, radius)
  const atEdge = smoothstep(radius.mul(0.6), radius.mul(1.6), drop)
  const onTop = smoothstep(0.75, 0.95, skyNormal.y)
  return atEdge.mul(onTop).mul(float(1).sub(lee)).mul(settings.cornices)
}

/**
 * Everything about one surface sample's blob: whether it exists, where its centre sits,
 * the plane it is cut below, its radius and its weight.
 */
export const shapeSeed = (
  position: Node<'vec3'>,
  faceNormal: Node<'vec3'>,
  index: Node<'uint'>,
  context: ShapingContext
) => {
  const { settings, grid, fallMap, windToward } = context

  const exposure = skyExposure(position, fallMap, settings.shelterSoftness, 8).toVar()
  // A downward face that still sees the sky is a one-sided plane modelled upside down.
  const isFlippedTop = faceNormal.y.lessThan(0).and(exposure.greaterThan(0.5))
  const skyNormal = select(isFlippedTop, faceNormal.negate(), faceNormal).toVar()

  const weight = exposure
    .mul(slopeHold(skyNormal.y, settings))
    .mul(patchCover(position, settings))
    .toVar()

  const { swell, lee } = windSwell(position, context)
  const cornice = corniceAmount(position, skyNormal, lee, context).toVar()

  const lump = hash(index.toFloat().mul(4).add(settings.seed.mul(7919)).add(1))
    .mul(2)
    .sub(1)
    .mul(settings.lumpiness)
    .add(1)
  const radius = grid.uniforms.radius
    .mul(swell)
    .mul(lump)
    .mul(cornice.mul(CORNICE_SWELL).add(1))

  const centre = position.add(windToward.mul(cornice.mul(grid.uniforms.radius.mul(CORNICE_REACH))))
  const holdsSnow = faceNormal.y.greaterThanEqual(0).or(isFlippedTop).and(weight.greaterThan(0.02))

  return { centre, skyNormal, radius, weight, holdsSnow }
}
