import {
  cameraViewMatrix,
  float,
  normalize,
  normalViewGeometry,
  normalWorldGeometry,
  vec4
} from 'three/tsl'
import { MeshSSSNodeMaterial, type Node } from 'three/webgpu'
import { createGlints } from './snow-glints'
import { grainNormal } from './snow-surface'
import type { SnowUniforms } from './snow-uniforms'

// Ice's refractive index in the visible range (Warren, "Optical Properties of Snow", 1982).
const ICE_IOR = 1.31

const toView = (direction: Node<'vec3'>) =>
  normalize(cameraViewMatrix.mul(vec4(direction, 0)).xyz)

/**
 * The snow body's surface, in three physically grounded parts:
 * - body: a rough, near-white dielectric with ice's IOR, with a fine world-space grain bump;
 * - subsurface: Barré-Brisebois & Bouchard's fast translucency ("Approximating Translucency
 *   for a Fast, Cheap and Convincing Subsurface Scattering Look", GDC 2011), tinted blue
 *   because ice absorbs red light first — Real Snow's subsurface radius is bluest too;
 * - sparkle: a sharp clearcoat lobe whose normal and strength come from random crystal
 *   facets, so the glints are lit, shadowed and reflected by the real lights.
 *
 * The body is a closed mesh, so front faces only, and no depth offsets of any kind.
 */
export const createSnowMaterial = (uniforms: SnowUniforms) => {
  const material = new MeshSSSNodeMaterial()

  material.normalNode = grainNormal(normalViewGeometry, uniforms)
  material.colorNode = uniforms.color
  material.roughnessNode = uniforms.roughness
  material.metalness = 0
  material.ior = ICE_IOR

  material.thicknessColorNode = uniforms.translucencyColor
  material.thicknessAttenuationNode = uniforms.translucency.mul(0.3)
  material.thicknessDistortionNode = float(0.25)
  material.thicknessAmbientNode = float(0.02)
  material.thicknessPowerNode = float(3)
  material.thicknessScaleNode = float(4)

  const glints = createGlints(uniforms, normalize(normalWorldGeometry))
  material.clearcoatNode = glints.strength
  material.clearcoatRoughnessNode = float(0.04)
  material.clearcoatNormalNode = toView(glints.normal)

  return material
}
