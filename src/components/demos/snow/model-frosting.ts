import { Mesh, type Color, type Material, type Object3D } from 'three'
import {
  clamp,
  dot,
  float,
  floor,
  fract,
  materialColor,
  materialRoughness,
  max,
  mix,
  mx_fractal_noise_float,
  normalWorld,
  positionWorld,
  radians,
  select,
  sin,
  smoothstep,
  storage
} from 'three/tsl'
import type { Node, UniformNode, WebGPURenderer } from 'three/webgpu'
import { skyExposure } from './sky-lookup'
import type { SnowBuild } from './snow-build'
import { MAX_CELLS } from './snow-grid'
import type { SnowfallSettings } from './snow-settings'
import { cellIndexOf } from './snow-splat'

// Water darkens a surface by filling the pores with something closer to its own refractive
// index, so less light scatters back out (Lekner & Dorf, "Why Some Things Are Darker When
// Wet", 1988) — and the film on top makes it glossier.
const WET_DARKENING = 0.5
const WET_GLOSS = 0.35
const POWDER_ROUGHNESS = 0.85

// The material accessors are typed without a node type, so they come without operators.
const baseColor = materialColor as unknown as Node<'vec3'>
const baseRoughness = materialRoughness as unknown as Node<'float'>

/**
 * Powder on surfaces too steep to hold a layer: anything facing roughly up, plus walls the
 * slanted snowfall is driven against. Only where flakes reach (the same sky map as the
 * snow), broken into specks that fill in as `dusting` rises.
 */
const dustCover = (settings: SnowfallSettings, build: SnowBuild) => {
  const exposure = skyExposure(positionWorld, build.fallMap, settings.shelterSoftness, 4)
  const facingUp = smoothstep(-0.15, 0.6, normalWorld.y)
  const windDriven = clamp(sin(radians(settings.windTilt)).mul(2), 0, 1)
  const windward = smoothstep(0.15, 0.85, dot(normalWorld, build.windToward.negate())).mul(windDriven)
  const reach = settings.dusting.mul(max(facingUp, windward)).mul(exposure)

  const powder = mx_fractal_noise_float(positionWorld.mul(35), 3, 2, 0.5).mul(0.5).add(0.5)
  const cutoff = float(1).sub(reach)
  return smoothstep(cutoff, cutoff.add(0.15), powder)
}

/** The snow's density at a world point, trilinearly from the build's grid; 0 outside it. */
const snowDensityAt = (position: Node<'vec3'>, build: SnowBuild) => {
  const { origin, cellSize, size } = build.grid.uniforms
  const values = storage(build.grid.fieldValues, 'float', MAX_CELLS).toReadOnly()
  const local = position.sub(origin).div(cellSize)
  const base = floor(local)
  const t = fract(local)
  const inside = base.x.greaterThanEqual(0).and(base.y.greaterThanEqual(0)).and(base.z.greaterThanEqual(0))
    .and(base.x.lessThan(size.x.sub(1))).and(base.y.lessThan(size.y.sub(1))).and(base.z.lessThan(size.z.sub(1)))

  // Clamped so the reads stay in the grid even where `inside` throws them away.
  const x = clamp(base.x, 0, size.x.sub(2)).toInt()
  const y = clamp(base.y, 0, size.y.sub(2)).toInt()
  const z = clamp(base.z, 0, size.z.sub(2)).toInt()
  const at = (dx: number, dy: number, dz: number) => values.element(cellIndexOf(x.add(dx), y.add(dy), z.add(dz), build.grid))

  const alongX = (dy: number, dz: number) => mix(at(0, dy, dz), at(1, dy, dz), t.x)
  const alongY = (dz: number) => mix(alongX(0, dz), alongX(1, dz), t.y)
  return select(inside, mix(alongY(0), alongY(1), t.z), float(0))
}

/**
 * The wet band: where the model is close to the snow but not under it. The density falls
 * off over a blob's radius past the snow's surface, so it already says "near the snow".
 */
const wetBand = (settings: SnowfallSettings, build: SnowBuild) => {
  const proximity = snowDensityAt(positionWorld, build).div(build.grid.uniforms.threshold)
  return smoothstep(0.08, 0.7, proximity).mul(settings.wetness)
}

const frostMaterial = (
  material: Material,
  renderer: WebGPURenderer,
  nodes: { dust: Node<'float'>; wet: Node<'float'>; snowColor: UniformNode<'color', Color> }
) => {
  const frosted = renderer.library.fromMaterial(material)
  if (!frosted || !('colorNode' in frosted)) return material

  const wetColor = baseColor.mul(mix(float(1), float(WET_DARKENING), nodes.wet))
  frosted.colorNode = mix(wetColor, nodes.snowColor, nodes.dust)

  if ('roughnessNode' in frosted) {
    const wetRoughness = baseRoughness.mul(mix(float(1), float(WET_GLOSS), nodes.wet))
    frosted.roughnessNode = mix(wetRoughness, float(POWDER_ROUGHNESS), nodes.dust)
  }

  material.dispose()
  return frosted
}

/**
 * Gives every material of the model the snow's marks: powder where a layer can't hold, and
 * a darker, glossier wet band where the snow melts against it. The materials are swapped for
 * their node equivalents (as the renderer would do anyway) with the colour and roughness
 * wrapped, so maps and everything else carry over.
 */
export const frostModel = (
  model: Object3D,
  renderer: WebGPURenderer,
  build: SnowBuild,
  settings: SnowfallSettings,
  snowColor: UniformNode<'color', Color>
) => {
  const wet = wetBand(settings, build)
  const nodes = { dust: dustCover(settings, build).mul(float(1).sub(wet)), wet, snowColor }

  model.traverse((object) => {
    if (!(object instanceof Mesh)) return
    object.material = Array.isArray(object.material)
      ? object.material.map((material) => frostMaterial(material, renderer, nodes))
      : frostMaterial(object.material, renderer, nodes)
  })
}
