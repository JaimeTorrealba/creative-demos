import { Box3, Group, Mesh, Sphere, type Material, type Object3D } from 'three'
import { disposeModel, fitModel, makeSnowOccluder } from './model-loading'
import type { SnowBuild } from './snow-build'

/** Every model is fitted so its longest side is this many metres. */
export const MODEL_SIZE = 4

/**
 * What hangs in the air: the current model and its snow body. Nothing else — no ground, no
 * other surfaces. The snow mesh draws whatever the GPU build last wrote, so swapping the
 * model only has to hand the new one to the build.
 */
export const createSnowStage = (
  snowMaterial: Material,
  build: SnowBuild,
  frost: (model: Object3D) => void
) => {
  const root = new Group()
  const snow = new Mesh(build.geometry, snowMaterial)
  snow.castShadow = true
  snow.receiveShadow = true
  // Its size is only known on the GPU, so there are no CPU bounds to cull with.
  snow.frustumCulled = false
  // The first (empty) draw creates its buffers for drawing; only then may the build write
  // to them (see markMeshDrawn in snow-build.ts).
  snow.onAfterRender = () => {
    build.markMeshDrawn()
    snow.onAfterRender = () => {}
  }
  root.add(snow)

  // Bounding sphere of the model, which the sun's shadow camera frames.
  const bounds = new Sphere()
  let model: Object3D | null = null

  const removeModel = () => {
    if (!model) return
    root.remove(model)
    disposeModel(model)
    model = null
  }

  const showModel = (next: Object3D) => {
    removeModel()
    model = next
    root.add(next)
    fitModel(next, MODEL_SIZE)
    makeSnowOccluder(next)
    frost(next)
    build.setModel(next)
    new Box3().setFromObject(next).getBoundingSphere(bounds)
  }

  const setSnowVisible = (visible: boolean) => (snow.visible = visible)

  return { root, bounds, showModel, setSnowVisible, dispose: removeModel }
}

export type SnowStage = ReturnType<typeof createSnowStage>
