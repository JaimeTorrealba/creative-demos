import type { Scene } from 'three'
import type { FolderApi } from 'tweakpane'
import type { WebGPURenderer } from 'three/webgpu'
import type { SnowStage } from './snow-stage'
import type { WinterLighting } from './winter-lighting'

interface SceneControlsOptions {
  stage: SnowStage
  lighting: WinterLighting
  renderer: WebGPURenderer
  scene: Scene
  status: { model: string }
  onPickModel: () => void
  onShowTorus: () => void
  // The blizzard is an add-on: falling snow around the model, off by default.
  onBlizzardToggle: (visible: boolean) => void
}

/**
 * Which model is in the snow, and whether the snow and the blizzard are shown. The glTF
 * picker opens the system file dialog; a file dropped anywhere on the page works too.
 */
export const addModelControls = (folder: FolderApi, options: SceneControlsOptions) => {
  const { stage, status, onPickModel, onShowTorus, onBlizzardToggle } = options
  const model = folder.addFolder({ title: 'Model' })
  model.addButton({ label: 'glTF model', title: 'Choose a .glb / .gltf file…' }).on(
    'click',
    onPickModel
  )
  model.addButton({ label: 'primitive', title: 'Back to the torus' }).on('click', onShowTorus)
  model.addBinding(status, 'model', { label: 'showing', readonly: true })

  const toggles = { snow: true, blizzard: false }
  model
    .addBinding(toggles, 'snow', { label: 'show snow' })
    .on('change', (event) => stage.setSnowVisible(event.value))
  model
    .addBinding(toggles, 'blizzard', { label: 'blizzard' })
    .on('change', (event) => onBlizzardToggle(event.value))
}

/** The sun, the sky's fill light and the camera's exposure. */
export const addLightingControls = (folder: FolderApi, options: SceneControlsOptions) => {
  const { lighting, renderer, scene } = options
  const light = folder.addFolder({ title: 'Lighting', expanded: false })

  const placeSun = () => lighting.placeSun()
  light
    .addBinding(lighting.sunAngles, 'height', {
      label: 'sun height (°)',
      min: 2,
      max: 89,
      step: 1
    })
    .on('change', placeSun)
  light
    .addBinding(lighting.sunAngles, 'direction', {
      label: 'sun direction (°)',
      min: 0,
      max: 360,
      step: 1
    })
    .on('change', placeSun)
  light.addBinding(lighting.sun, 'intensity', {
    label: 'sun strength',
    min: 0,
    max: 10,
    step: 0.1
  })

  const sunColor = { hex: `#${lighting.sun.color.getHexString()}` }
  light
    .addBinding(sunColor, 'hex', { label: 'sun colour', view: 'color' })
    .on('change', (event) => lighting.sun.color.set(event.value))

  light.addBinding(scene, 'environmentIntensity', {
    label: 'sky light',
    min: 0,
    max: 3,
    step: 0.05
  })
  light.addBinding(renderer, 'toneMappingExposure', {
    label: 'camera exposure',
    min: 0.2,
    max: 3,
    step: 0.05
  })
}

export type { SceneControlsOptions }
