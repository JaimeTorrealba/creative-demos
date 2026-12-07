import {
  Color,
  DoubleSide,
  HalfFloatType,
  Matrix4,
  OrthographicCamera,
  Vector3,
  type Scene,
  type Sphere
} from 'three'
import { dot, positionWorld, uniform, vec3 } from 'three/tsl'
import { MeshBasicNodeMaterial, RenderTarget, type Node, type WebGPURenderer } from 'three/webgpu'

/** Objects on this layer block falling snow. The main camera keeps seeing them on layer 0. */
export const OCCLUDER_LAYER = 3

// 2048 texels across a ~6 m map is about 3 mm each.
const MAP_SIZE = 2048

type ClearColorTarget = Parameters<WebGPURenderer['getClearColor']>[0]

const createSkyMapUniforms = () => ({
  viewProjection: uniform(new Matrix4()),
  center: uniform(new Vector3()),
  radius: uniform(1),
  // Unit vector towards the sky: against the fall direction, or straight up.
  skyward: uniform(new Vector3(0, 1, 0))
})

export type SkyMapUniforms = ReturnType<typeof createSkyMapUniforms>

/**
 * How far a point sits towards the sky, remapped to 0..1 across the map's bounding sphere.
 * The map pass writes it for the surface nearest the sky; readers recompute it for their own
 * point and compare. An empty texel reads 0: nothing between that point and the sky.
 */
export const skywardDistance = (position: Node<'vec3'>, map: SkyMapUniforms) =>
  dot(position.sub(map.center), map.skyward).div(map.radius.mul(2)).add(0.5)

/**
 * A view of the model from the sky, keeping in every texel the surface hit first — the
 * flake-occlusion map of Ohlsson & Seipel's "Real-time Rendering of Accumulated Snow" (2004),
 * after Fearing's "Computer Modelling of Fallen Snow" (2000). The snow uses two: one along
 * the fall direction for shelter, one straight down as a height map for the wind.
 *
 * Re-rendered only when the model or the wind changes.
 */
export const createSkyMap = () => {
  const uniforms = createSkyMapUniforms()
  // Half float keeps the map filterable everywhere; float32 filtering is optional.
  const target = new RenderTarget(MAP_SIZE, MAP_SIZE, { type: HalfFloatType })

  const camera = new OrthographicCamera()
  camera.layers.set(OCCLUDER_LAYER)
  // Never parallel to the view direction, which stays within 60° of straight down.
  camera.up.set(0, 0, -1)

  const material = new MeshBasicNodeMaterial({ side: DoubleSide })
  material.colorNode = vec3(skywardDistance(positionWorld, uniforms), 0, 0)
  material.toneMapped = false
  material.fog = false

  const aimCamera = (bounds: Sphere, skyward: Vector3) => {
    const radius = bounds.radius
    camera.left = -radius
    camera.right = radius
    camera.top = radius
    camera.bottom = -radius
    camera.near = 0
    camera.far = radius * 2.02
    camera.position.copy(bounds.center).addScaledVector(skyward, radius * 1.01)
    camera.lookAt(bounds.center)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()

    uniforms.viewProjection.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    uniforms.center.value.copy(bounds.center)
    uniforms.radius.value = radius
    uniforms.skyward.value.copy(skyward)
  }

  // The background and clear colour are swapped out for the pass, so empty texels read 0.
  const renderToTarget = (renderer: WebGPURenderer, scene: Scene) => {
    const previousBackground = scene.background
    const previousOverride = scene.overrideMaterial
    const previousTarget = renderer.getRenderTarget()
    // getClearColor() is typed for a Color4 but only copies r, g and b into the target.
    const previousClearColor = renderer.getClearColor(new Color() as ClearColorTarget)
    const previousClearAlpha = renderer.getClearAlpha()

    scene.background = null
    scene.overrideMaterial = material
    renderer.setClearColor(0x000000, 1)
    renderer.setRenderTarget(target)
    renderer.render(scene, camera)

    renderer.setRenderTarget(previousTarget)
    renderer.setClearColor(previousClearColor, previousClearAlpha)
    scene.overrideMaterial = previousOverride
    scene.background = previousBackground
  }

  const render = (renderer: WebGPURenderer, scene: Scene, bounds: Sphere, skyward: Vector3) => {
    aimCamera(bounds, skyward)
    renderToTarget(renderer, scene)
  }

  const dispose = () => {
    target.dispose()
    material.dispose()
  }

  return { uniforms, texture: target.texture, render, dispose }
}

export type SkyMap = ReturnType<typeof createSkyMap>
