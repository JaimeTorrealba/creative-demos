import { Color } from 'three'
import { uniform } from 'three/tsl'

/**
 * The snow's look, as TSL uniforms so the pane binds straight to `.value` and changes show
 * immediately — none of these rebuild the snow body.
 */
export const createSnowUniforms = () => ({
  color: uniform(new Color('#f2f5f9')),
  roughness: uniform(0.62),
  grainMillimetres: uniform(1.2),
  translucency: uniform(1),
  translucencyColor: uniform(new Color('#5fa8ff')),
  sparkle: uniform(1),
  sparkleMillimetres: uniform(7),
  sparkleAmount: uniform(0.3)
})

export type SnowUniforms = ReturnType<typeof createSnowUniforms>
