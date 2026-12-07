import { float, max, select, step, texture, vec2, vec4 } from 'three/tsl'
import type { Node } from 'three/webgpu'
import { skywardDistance, type SkyMap } from './sky-maps'

// Taps on a Vogel (golden-angle) spiral: an even disk of samples with no visible pattern.
const GOLDEN_ANGLE = 2.399963
const createTaps = (count: number) =>
  Array.from({ length: count }, (_, index) => {
    const radius = Math.sqrt((index + 0.5) / count)
    const angle = index * GOLDEN_ANGLE
    return { x: radius * Math.cos(angle), y: radius * Math.sin(angle), radius }
  })

// The map is ~3 mm per texel in half float; this keeps a flat top from sheltering itself.
const SELF_BIAS = 0.01
// A tap further along a slope legitimately sits higher than the point itself. Let it rise
// up to tan(60°) per metre of tap distance before it counts as a roof overhead.
const SLOPE_SLACK = 1.7
// Steps along the upwind line for the shelter index.
const UPWIND_STEPS = 6

const projectToMap = (position: Node<'vec3'>, map: SkyMap) =>
  map.uniforms.viewProjection.mul(vec4(position, 1)).xy.mul(0.5).add(0.5)

const isInsideMap = (mapUv: Node<'vec2'>) =>
  mapUv.x
    .greaterThan(0)
    .and(mapUv.x.lessThan(1))
    .and(mapUv.y.greaterThan(0))
    .and(mapUv.y.lessThan(1))

// Explicit level 0: compute shaders have no derivatives to pick a mipmap with.
const firstHitAt = (map: SkyMap, mapUv: Node<'vec2'>) => texture(map.texture, mapUv).level(0).r

/**
 * Fraction of falling flakes that reach this point (Fearing's "exposure"), 0..1. Several taps
 * around the point give a soft edge to shelter, standing in for flakes that flutter sideways
 * on their way down. Points outside the map are open sky.
 */
export const skyExposure = (
  position: Node<'vec3'>,
  map: SkyMap,
  softness: Node<'float'>,
  tapCount: number
) => {
  const ownDistance = skywardDistance(position, map.uniforms)
  const center = projectToMap(position, map)
  const mapDiameter = map.uniforms.radius.mul(2)
  const tapRadius = softness.div(mapDiameter)

  let reached: Node<'float'> = float(0)
  for (const tap of createTaps(tapCount)) {
    const firstHit = firstHitAt(map, center.add(vec2(tap.x, tap.y).mul(tapRadius)))
    const slack = softness.mul(tap.radius * SLOPE_SLACK).add(SELF_BIAS).div(mapDiameter)
    reached = reached.add(step(firstHit, ownDistance.add(slack)))
  }

  return select(isInsideMap(center), reached.div(tapCount), float(1))
}

/**
 * World height of the topmost surface above (x, z), from the straight-down map. Outside the
 * model it reads as the bottom of the map's sphere: open air, far below anything.
 */
export const topHeightAt = (position: Node<'vec3'>, topMap: SkyMap) => {
  const { center, radius } = topMap.uniforms
  const mapUv = projectToMap(position, topMap)
  const stored = select(isInsideMap(mapUv), firstHitAt(topMap, mapUv), float(0))
  return stored.sub(0.5).mul(radius.mul(2)).add(center.y)
}

/**
 * Winstral's maximum upwind slope, Sx ("Spatial Snow Modeling of Wind-Redistributed Snow
 * Using Terrain-Based Parameters", 2002), returned as a tangent: the steepest rise from the
 * point to anything upwind within `reach`. Positive means sheltered from the wind — snow
 * settles out there. Negative means exposed — the wind scours it away.
 */
export const upwindShelter = (
  position: Node<'vec3'>,
  topMap: SkyMap,
  windToward: Node<'vec3'>,
  reach: Node<'float'>
) => {
  let steepest: Node<'float'> = float(-4)
  for (let stepIndex = 1; stepIndex <= UPWIND_STEPS; stepIndex++) {
    const distance = reach.mul(stepIndex / UPWIND_STEPS)
    const upwind = position.sub(windToward.mul(distance))
    const rise = topHeightAt(upwind, topMap).sub(position.y).div(distance)
    steepest = max(steepest, rise)
  }
  return steepest
}

/** How far the surface drops just downwind of the point — a lee edge cornices grow over. */
export const downwindDrop = (
  position: Node<'vec3'>,
  topMap: SkyMap,
  windToward: Node<'vec3'>,
  distance: Node<'float'>
) => position.y.sub(topHeightAt(position.add(windToward.mul(distance)), topMap))

