import {
  DirectionalLight,
  EquirectangularReflectionMapping,
  MathUtils,
  Vector3,
  type Scene,
  type Sphere
} from 'three'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'

const SKY_URL = '/snow/snowy_hillside_1k.hdr'

/**
 * A winter afternoon: a snowy-hillside HDRI as both the backdrop and the soft, slightly blue
 * skylight that fills the shadows on snow, and a low warm sun for long shadows and glints.
 */
export const createWinterLighting = async (scene: Scene) => {
  const sky = await new HDRLoader().loadAsync(SKY_URL)
  sky.mapping = EquirectangularReflectionMapping
  scene.environment = sky
  scene.background = sky

  const sun = new DirectionalLight('#fff1dc', 3.2)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.02

  // Degrees: elevation above the horizon, and compass direction the light comes from.
  const sunAngles = { height: 28, direction: 140 }
  let lastBounds: Sphere | null = null

  const placeSun = (bounds: Sphere | null = lastBounds) => {
    if (!bounds) return
    lastBounds = bounds

    const toSun = new Vector3().setFromSphericalCoords(
      1,
      MathUtils.degToRad(90 - sunAngles.height),
      MathUtils.degToRad(sunAngles.direction)
    )
    sun.target.position.copy(bounds.center)
    sun.position.copy(bounds.center).addScaledVector(toSun, bounds.radius * 3)

    const shadowCamera = sun.shadow.camera
    shadowCamera.left = -bounds.radius
    shadowCamera.right = bounds.radius
    shadowCamera.top = bounds.radius
    shadowCamera.bottom = -bounds.radius
    shadowCamera.near = bounds.radius
    shadowCamera.far = bounds.radius * 5
    shadowCamera.updateProjectionMatrix()
  }

  const dispose = () => {
    scene.environment = null
    scene.background = null
    sky.dispose()
    sun.dispose()
  }

  return { sun, sunAngles, placeSun, dispose }
}

export type WinterLighting = Awaited<ReturnType<typeof createWinterLighting>>
