import {
  abs,
  cross,
  dFdx,
  dFdy,
  dot,
  float,
  fwidth,
  length,
  mx_noise_float,
  normalize,
  positionView,
  positionWorld,
  sign,
  smoothstep
} from 'three/tsl'
import type { Node } from 'three/webgpu'
import type { SnowUniforms } from './snow-uniforms'

// Settled snow has two visible scales of texture: clumps a couple of centimetres across and
// the grains inside them.
const CLUMP_WAVELENGTH = 0.025
const GRAIN_WAVELENGTH = 0.006

/** 1 while a pixel is much smaller than the feature, 0 once it covers it — stops shimmer. */
const fadeBelowPixel = (wavelength: number, footprint: Node<'float'>) =>
  float(1).sub(smoothstep(wavelength * 0.25, wavelength, footprint))

const grainHeight = (
  position: Node<'vec3'>,
  footprint: Node<'float'>,
  uniforms: SnowUniforms
) => {
  const clumps = mx_noise_float(position.div(CLUMP_WAVELENGTH)).mul(
    fadeBelowPixel(CLUMP_WAVELENGTH, footprint)
  )
  const grains = mx_noise_float(position.div(GRAIN_WAVELENGTH))
    .mul(0.5)
    .mul(fadeBelowPixel(GRAIN_WAVELENGTH, footprint))
  return clumps.add(grains).mul(uniforms.grainMillimetres.mul(0.001))
}

/**
 * The snow's fine surface texture as a bump on the view-space normal, using Mikkelsen's
 * surface-gradient method ("Bump Mapping Unparametrized Surfaces on the GPU", 2010) — it
 * needs no UVs or tangents, which a snow shell built from an arbitrary model does not have.
 *
 * The height is procedural in world space and measured in metres, so the screen-space
 * derivatives are left unnormalised: the bump keeps its real-world size at any distance.
 */
export const grainNormal = (baseNormalView: Node<'vec3'>, uniforms: SnowUniforms) => {
  const footprint = length(fwidth(positionWorld))

  // Forward differences, one pixel right and one pixel up (Mikkelsen's listing 2).
  const height = grainHeight(positionWorld, footprint, uniforms)
  const heightStepX = grainHeight(positionWorld.add(dFdx(positionWorld)), footprint, uniforms).sub(
    height
  )
  const heightStepY = grainHeight(positionWorld.add(dFdy(positionWorld)), footprint, uniforms).sub(
    height
  )

  const sigmaX = dFdx(positionView)
  const sigmaY = dFdy(positionView)
  const r1 = cross(sigmaY, baseNormalView)
  const r2 = cross(baseNormalView, sigmaX)
  const determinant = dot(sigmaX, r1)
  const gradient = sign(determinant).mul(r1.mul(heightStepX).add(r2.mul(heightStepY)))

  return normalize(abs(determinant).mul(baseNormalView).sub(gradient))
}
