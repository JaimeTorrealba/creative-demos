import type { Color } from 'three'
import type { FolderApi } from 'tweakpane'
import type { SnowfallSettings } from './snow-settings'
import type { SnowUniforms } from './snow-uniforms'

/** One slider's label and range. A type alias, not an interface, so it fits tweakpane's
 * index-signature params. */
type SliderSpec = {
  label: string
  min: number
  max: number
  step: number
}

type SettingKey = Exclude<keyof SnowfallSettings, 'seed'>

const snowfallSliders: [SettingKey, SliderSpec][] = [
  ['depth', { label: 'depth (m)', min: 0.04, max: 0.6, step: 0.01 }],
  ['maxSlope', { label: 'steepest slope that holds snow (°)', min: 5, max: 85, step: 1 }],
  ['slopeSoftness', { label: 'slope fade (°)', min: 1, max: 40, step: 1 }],
  ['lumpiness', { label: 'lumpiness', min: 0, max: 0.8, step: 0.01 }],
  ['patchiness', { label: 'bare patches', min: 0, max: 1, step: 0.01 }]
]

// The fall direction changes what the sky maps see, so these redraw them too.
const fallSliders: [SettingKey, SliderSpec][] = [
  ['windTilt', { label: 'snow falls slanted (°)', min: 0, max: 60, step: 1 }],
  ['windFrom', { label: 'wind blows from (°)', min: 0, max: 360, step: 1 }]
]

const windSliders: [SettingKey, SliderSpec][] = [
  ['leeDrifts', { label: 'piles up behind things', min: 0, max: 1.5, step: 0.01 }],
  ['cornices', { label: 'cornices over edges', min: 0, max: 1, step: 0.01 }],
  ['shelterSoftness', { label: 'soft shelter edge (m)', min: 0, max: 0.5, step: 0.01 }],
  ['driftStrength', { label: 'bumpy swells', min: 0, max: 1, step: 0.01 }],
  ['driftSize', { label: 'swell size (m)', min: 0.2, max: 6, step: 0.1 }]
]

// Shading on the model only: these never rebuild the snow.
const modelSliders: [SettingKey, SliderSpec][] = [
  ['dusting', { label: 'powder on steep faces', min: 0, max: 1, step: 0.01 }],
  ['wetness', { label: 'wet band below snow', min: 0, max: 1, step: 0.01 }]
]

interface SnowfallHandlers {
  onSnowfallChange: () => void
  onWindChange: () => void
}

/**
 * How much snow, where it settles and what the wind does to it. Each change re-runs the GPU
 * build on the next frame, so the snow follows the slider while it is dragged.
 */
export const addSnowfallControls = (
  folder: FolderApi,
  settings: SnowfallSettings,
  handlers: SnowfallHandlers
) => {
  const bindAll = (target: FolderApi, sliders: [SettingKey, SliderSpec][], onChange?: () => void) => {
    for (const [key, spec] of sliders) {
      const binding = target.addBinding(settings[key], 'value', spec)
      if (onChange) binding.on('change', onChange)
    }
  }

  const snowfall = folder.addFolder({ title: 'Snowfall' })
  bindAll(snowfall, snowfallSliders, handlers.onSnowfallChange)
  snowfall
    .addButton({ label: 'blob layout', title: 'Let it snow again' })
    .on('click', () => {
      settings.seed.value++
      handlers.onSnowfallChange()
    })

  const wind = folder.addFolder({ title: 'Wind' })
  bindAll(wind, fallSliders, handlers.onWindChange)
  bindAll(wind, windSliders, handlers.onSnowfallChange)

  const model = folder.addFolder({ title: 'Snow on the model' })
  bindAll(model, modelSliders)
}

// Tweakpane hands colours back as hex strings; the uniforms hold linear-space Colors.
const bindColor = (folder: FolderApi, target: { value: Color }, label: string) => {
  const params = { hex: `#${target.value.getHexString()}` }
  folder
    .addBinding(params, 'hex', { label, view: 'color' })
    .on('change', (event) => target.value.set(event.value))
}

/** What the snow looks like up close. Shading only — these never rebuild the body. */
export const addLookControls = (folder: FolderApi, uniforms: SnowUniforms) => {
  const look = folder.addFolder({ title: 'Snow look', expanded: false })
  bindColor(look, uniforms.color, 'colour')
  look.addBinding(uniforms.roughness, 'value', {
    label: 'roughness',
    min: 0.05,
    max: 1,
    step: 0.01
  })
  look.addBinding(uniforms.grainMillimetres, 'value', {
    label: 'surface grain (mm)',
    min: 0,
    max: 5,
    step: 0.1
  })
  look.addBinding(uniforms.translucency, 'value', {
    label: 'light through snow',
    min: 0,
    max: 4,
    step: 0.05
  })
  bindColor(look, uniforms.translucencyColor, 'light-through colour')
  look.addBinding(uniforms.sparkle, 'value', { label: 'sparkle', min: 0, max: 1, step: 0.01 })
  look.addBinding(uniforms.sparkleAmount, 'value', {
    label: 'sparkle amount',
    min: 0,
    max: 1,
    step: 0.01
  })
  look.addBinding(uniforms.sparkleMillimetres, 'value', {
    label: 'crystal size (mm)',
    min: 2,
    max: 25,
    step: 0.5
  })
}
