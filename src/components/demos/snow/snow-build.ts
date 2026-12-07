import { Box3, Sphere, Vector3, type Object3D, type Scene } from 'three'
import { uniform } from 'three/tsl'
import type { ComputeNode, WebGPURenderer } from 'three/webgpu'
import { createSkyMap } from './sky-maps'
import { createSnowGrid } from './snow-grid'
import { createSnowMesher } from './snow-mesher'
import { fallDirectionOf, windTowardOf, type SnowfallSettings } from './snow-settings'
import { createFieldPasses, createSplatPass } from './snow-splat'
import { createSurfaceSamples, type SurfaceSamples } from './surface-samples'

const STRAIGHT_UP = new Vector3(0, 1, 0)

/**
 * The snow body, built entirely on the GPU, the way Blender's Real Snow add-on builds it:
 * blobs on every face that can hold snow, melted into one mesh. Each build is a handful of
 * compute passes — splat the blobs into a density grid, then Surface Nets over it — cheap
 * enough to re-run on every slider step. Nothing runs when nothing changed.
 *
 * Only the surface samples come from the CPU, once per model.
 */
export const createSnowBuild = (settings: SnowfallSettings) => {
  const fallMap = createSkyMap()
  const topMap = createSkyMap()
  const grid = createSnowGrid()
  const field = createFieldPasses(grid)
  const mesher = createSnowMesher(grid)
  const windToward = uniform(new Vector3(0, 0, -1))
  const context = { settings, grid, fallMap, topMap, windToward }

  const modelBox = new Box3()
  const mapBounds = new Sphere()
  let samples: SurfaceSamples | null = null
  let splat: ComputeNode | null = null
  let areMapsStale = true
  let isSnowStale = true
  // WebGPU fixes a buffer's usage when it is created, and three creates it for whichever
  // use comes first. The mesh's index buffer must be created by a draw (as an index buffer,
  // which three also makes writable by compute); created by the compute pass first, it can
  // never be bound as an index buffer. So nothing is built until the empty mesh has drawn.
  let hasMeshDrawn = false
  const markMeshDrawn = () => (hasMeshDrawn = true)

  const disposeModelPasses = () => {
    splat?.dispose()
    splat = null
    samples = null
  }

  /** The model must already be placed, and on the occluder layer. */
  const setModel = (model: Object3D) => {
    disposeModelPasses()
    samples = createSurfaceSamples(model)
    splat = createSplatPass(samples, context, field.sums)
    modelBox.setFromObject(model)
    modelBox.getBoundingSphere(mapBounds)
    // A little margin, so the maps also cover snow overhanging the model's edges.
    mapBounds.radius *= 1.3
    areMapsStale = true
  }

  const markWindChanged = () => {
    areMapsStale = true
    isSnowStale = true
  }
  const markSnowfallChanged = () => (isSnowStale = true)

  const renderSkyMaps = (renderer: WebGPURenderer, scene: Scene) => {
    fallMap.render(renderer, scene, mapBounds, fallDirectionOf(settings).negate())
    topMap.render(renderer, scene, mapBounds, STRAIGHT_UP)
    windToward.value.copy(windTowardOf(settings))
    areMapsStale = false
  }

  /** Call once per frame, before rendering; it only does work when something changed. */
  const update = (renderer: WebGPURenderer, scene: Scene) => {
    if (!samples || !splat || !hasMeshDrawn) return
    if (areMapsStale) {
      renderSkyMaps(renderer, scene)
      isSnowStale = true
    }
    if (!isSnowStale) return

    grid.layOut(modelBox, settings, samples.density)
    renderer.compute([field.clear, splat, field.resolve, ...mesher.passes])
    isSnowStale = false
  }

  const dispose = () => {
    disposeModelPasses()
    fallMap.dispose()
    topMap.dispose()
    mesher.geometry.dispose()
  }

  return {
    geometry: mesher.geometry,
    grid,
    fallMap,
    windToward,
    setModel,
    markMeshDrawn,
    markWindChanged,
    markSnowfallChanged,
    update,
    dispose
  }
}

export type SnowBuild = ReturnType<typeof createSnowBuild>
