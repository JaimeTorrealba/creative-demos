import {
  cos,
  float,
  floor,
  fract,
  fwidth,
  hash,
  length,
  max,
  normalize,
  positionWorld,
  select,
  sin,
  smoothstep,
  sqrt,
  step,
  vec3
} from 'three/tsl'
import type { Node } from 'three/webgpu'
import type { SnowUniforms } from './snow-uniforms'

// Keeps cell coordinates positive (the hash reads them as unsigned) for a scene ±300 m across.
const CELL_OFFSET = 32768
// How far a crystal facet may tip away from the surface normal. Snow grains are oriented
// almost at random, so the cone is wide.
const FACET_SPREAD = 0.9
// Each LOD level's cells are this many times bigger than the one before.
const COARSE_SCALE = 4

const cellSeed = (cell: Node<'vec3'>) =>
  floor(cell.x.add(hash(cell.y.add(hash(cell.z).mul(65536))).mul(65536)))

/**
 * One ice crystal per world-space cell, in the spirit of Jakob et al.'s "Discrete
 * Stochastic Microfacet Models" (2014): instead of a smooth statistical lobe, a finite set
 * of mirror-like facets, each with its own random orientation. Only the few facets that
 * happen to face the half-vector flash, so the sparkle twinkles as the camera moves.
 */
const crystalAt = (
  position: Node<'vec3'>,
  surfaceNormal: Node<'vec3'>,
  cellSize: Node<'float'>,
  uniforms: SnowUniforms
) => {
  const scaled = position.div(cellSize)
  const seed = cellSeed(floor(scaled).add(CELL_OFFSET))
  const random = (stream: number) => hash(seed.mul(8).add(stream))

  // Only some cells hold a crystal large enough to see.
  const exists = step(random(0), uniforms.sparkleAmount)

  // A small round crystal at a random spot in its cell, rather than the whole cube.
  const spot = vec3(random(1), random(2), random(3))
  const distanceToSpot = length(fract(scaled).sub(spot))
  const footprint = float(1).sub(smoothstep(0.12, 0.4, distanceToSpot))

  // Uniformly random direction, tipped onto the surface normal.
  const z = random(4).mul(2).sub(1)
  const azimuth = random(5).mul(Math.PI * 2)
  const ring = sqrt(float(1).sub(z.mul(z)))
  const tilt = vec3(ring.mul(cos(azimuth)), ring.mul(sin(azimuth)), z)
  const facetNormal = normalize(surfaceNormal.add(tilt.mul(FACET_SPREAD)))

  return { mask: exists.mul(footprint), normal: facetNormal }
}

/**
 * Two cell sizes, crossfaded by screen footprint, so a crystal is never much smaller than a
 * pixel (it would alias into noise) or much bigger (it would read as a blob). The fade is
 * gradual: a hard switch draws a seam that sweeps over the snow as the camera moves. Past
 * the coarse level the glints fade out and distant snow is just its diffuse sheen.
 */
export const createGlints = (uniforms: SnowUniforms, surfaceNormal: Node<'vec3'>) => {
  const pixelSize = length(fwidth(positionWorld))
  const fineSize = uniforms.sparkleMillimetres.mul(0.001)
  const coarseSize = fineSize.mul(COARSE_SCALE)

  const fine = crystalAt(positionWorld, surfaceNormal, fineSize, uniforms)
  const coarse = crystalAt(positionWorld, surfaceNormal, coarseSize, uniforms)

  const fineWeight = float(1).sub(smoothstep(fineSize.mul(0.3), fineSize.mul(0.9), pixelSize))
  const coarseWeight = float(1)
    .sub(fineWeight)
    .mul(float(1).sub(smoothstep(coarseSize.mul(0.4), coarseSize.mul(0.8), pixelSize)))
  const fineGlint = fine.mask.mul(fineWeight)
  const coarseGlint = coarse.mask.mul(coarseWeight)

  // One clearcoat normal per pixel: whichever crystal is brighter here supplies it.
  return {
    strength: max(fineGlint, coarseGlint).mul(uniforms.sparkle),
    normal: select(fineGlint.greaterThanEqual(coarseGlint), fine.normal, coarse.normal)
  }
}
