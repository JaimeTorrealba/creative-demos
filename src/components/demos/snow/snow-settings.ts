import { MathUtils, Vector3 } from 'three'
import { uniform } from 'three/tsl'

/**
 * Everything that decides the shape of the snow, and what it does to the model, as TSL
 * uniforms: the GPU build (snow-build.ts) reads them directly, so a slider change only means
 * re-running the build, which is fast enough to do while dragging. Models are fitted to a few
 * metres (MODEL_SIZE in snow-stage.ts), so lengths are in metres and angles in degrees.
 */
export const createSnowfallSettings = () => ({
  // How thick the snow sits on a flat, open surface.
  depth: uniform(0.16),
  // Angle of repose: fresh snow holds on slopes up to roughly 50–60° before it slides off.
  // Real Snow keeps faces within ~61° of up.
  maxSlope: uniform(58),
  slopeSoftness: uniform(18),
  // How far from vertical the flakes fall, and the compass direction the wind blows from.
  windTilt: uniform(12),
  windFrom: uniform(300),
  // Radius over which shelter fades out at the edge of an overhang.
  shelterSoftness: uniform(0.08),
  // Random size of the individual blobs the snow is built from (0 = perfectly smooth).
  lumpiness: uniform(0.35),
  // Noise swells: how strong, and how far apart.
  driftStrength: uniform(0.3),
  driftSize: uniform(1.4),
  // Wind redistribution: snow piling up behind obstacles (and scoured off exposed crests),
  // and lips of snow blown out over downwind edges.
  leeDrifts: uniform(0.6),
  cornices: uniform(0.5),
  // Bare patches breaking up the cover.
  patchiness: uniform(0.3),
  // What the snow does to the model: powder on faces too steep to hold a layer, and the
  // darker, glossier wet band where it melts against the model.
  dusting: uniform(0.5),
  wetness: uniform(0.6),
  // Seed for the blob layout; change it for a different, equally plausible snowfall.
  seed: uniform(1)
})

export type SnowfallSettings = ReturnType<typeof createSnowfallSettings>

/** Unit vector the flakes travel along — downwards, pushed away from where the wind comes. */
export const fallDirectionOf = (settings: SnowfallSettings) => {
  const tilt = MathUtils.degToRad(settings.windTilt.value)
  const from = MathUtils.degToRad(settings.windFrom.value)
  return new Vector3(
    -Math.sin(tilt) * Math.sin(from),
    -Math.cos(tilt),
    -Math.sin(tilt) * Math.cos(from)
  )
}

/** Horizontal unit vector the wind blows towards. */
export const windTowardOf = (settings: SnowfallSettings) => {
  const from = MathUtils.degToRad(settings.windFrom.value)
  return new Vector3(-Math.sin(from), 0, -Math.cos(from))
}

/** Mulberry32: a tiny seeded PRNG, so the surface samples are the same on every load. */
export const createRandom = (seed: number) => {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
}
