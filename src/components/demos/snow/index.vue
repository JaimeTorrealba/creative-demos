<script setup lang="ts">
// Snow settles on any Y-up model, floating in the air. The snow is a real body, built the way
// Blender's Real Snow add-on builds it — blobs scattered over every face the sky can reach
// and gentle enough to hold snow, melted into one mesh — but entirely on the GPU, so it
// follows the sliders live. Nothing is rebuilt while nothing changes. The view supplies only
// the canvas, camera and controls; everything else is here.
import { useLoop, useTresContext } from '@tresjs/core'
import type { Object3D } from 'three'
import { WebGPURenderer } from 'three/webgpu'
import { onUnmounted, ref } from 'vue'
import { useTweakpane } from '../../../composables/useTweakpane'
import Blizzard from './blizzard.vue'
import { frostModel } from './model-frosting'
import {
  createModelLoader,
  createTorusModel,
  listenForDroppedModels,
  pickModelFile
} from './model-loading'
import { addLightingControls, addModelControls, type SceneControlsOptions } from './scene-pane'
import { createSnowBuild } from './snow-build'
import { createSnowMaterial } from './snow-material'
import { addLookControls, addSnowfallControls } from './snow-pane'
import { createSnowfallSettings } from './snow-settings'
import { createSnowStage } from './snow-stage'
import { createSnowUniforms } from './snow-uniforms'
import { createWinterLighting } from './winter-lighting'

// Node materials, compute and KTX2 all need the live backend. The top-level await is what
// makes the <Suspense> wrapper in the view meaningful.
const { renderer, scene } = useTresContext()
const rendererInstance = renderer.instance
if (!(rendererInstance instanceof WebGPURenderer)) {
  throw new Error('The snow demo needs a WebGPURenderer.')
}
await rendererInstance.init()

// The build sums blobs with storage-buffer atomics, which only the WebGPU backend has; the
// WebGL 2 fallback can't run it.
const hasWebGPU = (rendererInstance.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true

const lighting = await createWinterLighting(scene.value)
const settings = createSnowfallSettings()
const uniforms = createSnowUniforms()
const build = createSnowBuild(settings)
const snowMaterial = createSnowMaterial(uniforms)
// Without WebGPU there is no snow to frost the model with, nor to draw.
const frost = (model: Object3D) => {
  if (hasWebGPU) frostModel(model, rendererInstance, build, settings, uniforms.color)
}
const stage = createSnowStage(snowMaterial, build, frost)
stage.setSnowVisible(hasWebGPU)
const models = createModelLoader(rendererInstance)

const { onBeforeRender } = useLoop()
onBeforeRender(() => {
  if (hasWebGPU) build.update(rendererInstance, scene.value)
})

const status = { model: hasWebGPU ? '' : 'needs a WebGPU browser' }

const showModel = (model: Object3D, name: string) => {
  stage.showModel(model)
  if (hasWebGPU) status.model = name
  lighting.placeSun(stage.bounds)
}

const showTorus = () => showModel(createTorusModel(), 'torus')
showTorus()

const showModelFile = async (file: File) => {
  status.model = `loading ${file.name}…`
  try {
    showModel(await models.loadModelFromFile(file), file.name)
  } catch (error) {
    status.model = `could not read ${file.name}`
    console.error(error)
  }
}

const pickAndShowModel = async () => {
  const file = await pickModelFile()
  if (file) await showModelFile(file)
}

const stopListeningForDrops = listenForDroppedModels(showModelFile)

const isBlizzardShown = ref(false)

const pane = useTweakpane('Snow', { alwaysVisible: true })
const sceneOptions: SceneControlsOptions = {
  stage,
  lighting,
  renderer: rendererInstance,
  scene: scene.value,
  status,
  onPickModel: pickAndShowModel,
  onShowTorus: showTorus,
  onBlizzardToggle: (visible) => (isBlizzardShown.value = visible)
}
addModelControls(pane, sceneOptions)
addSnowfallControls(pane, settings, {
  onSnowfallChange: build.markSnowfallChanged,
  onWindChange: build.markWindChanged
})
addLookControls(pane, uniforms)
addLightingControls(pane, sceneOptions)

onUnmounted(() => {
  stopListeningForDrops()
  stage.dispose()
  build.dispose()
  snowMaterial.dispose()
  lighting.dispose()
  models.dispose()
})
</script>

<template>
  <primitive :object="stage.root" />
  <primitive :object="lighting.sun" />
  <primitive :object="lighting.sun.target" />
  <Blizzard v-if="isBlizzardShown" />
</template>
