import { Vector3, type Box3 } from 'three'
import { uniform } from 'three/tsl'
import { StorageBufferAttribute } from 'three/webgpu'
import type { SnowfallSettings } from './snow-settings'

/** The density grid's capacity. Bigger snow gets coarser cells rather than more of them. */
export const MAX_CELLS = 4_000_000
// Grid cells per unit of snow depth: enough to round a rim smoothly.
const CELLS_PER_DEPTH = 6
// Blob radius per unit of snow depth: with the threshold below, the summed field's
// iso-surface then sits at `depth` above a flat, fully covered surface.
export const RADIUS_PER_DEPTH = 1.6
// Blob spacing as a fraction of radius: dense enough that neighbours melt into one body.
const SPACING_PER_RADIUS = 0.4
// Densities are summed as fixed-point integers, since WebGPU only has integer atomics.
export const FIXED_POINT_SCALE = 65536

/**
 * The iso-level that puts the snow's top `depth` above a flat, fully covered surface.
 *
 * Each blob adds (1 − r²/R²)³ inside its radius R (Wyvill's soft-object kernel). Blobs
 * spread over a plane at `density` per square metre sum, at height h, to
 * density · πR²/4 · (1 − h²/R²)⁴ — so that value at h = depth is the threshold.
 */
const snowThreshold = (depth: number, density: number) => {
  const radius = depth * RADIUS_PER_DEPTH
  const falloff = 1 - (depth / radius) ** 2
  return ((density * Math.PI * radius * radius) / 4) * falloff ** 4
}

/** Real Snow's density, rewritten: blobs per square metre for this depth. */
const blobsPerSquareMetre = (depth: number) => {
  const spacing = depth * RADIUS_PER_DEPTH * SPACING_PER_RADIUS
  return 1 / (spacing * spacing)
}

/** Furthest a blob can reach past the surface it sits on, for every setting at once. */
const largestReach = (settings: SnowfallSettings) => {
  const radius = settings.depth.value * RADIUS_PER_DEPTH
  const growth =
    (1 + settings.lumpiness.value) *
    (1 + settings.driftStrength.value + settings.leeDrifts.value) *
    (1 + 0.4 * settings.cornices.value)
  return radius * growth + radius * 1.3 * settings.cornices.value
}

// +2 so the outermost layer of cells is empty and the surface always closes.
const cellsAlong = (extent: Vector3, cell: number) =>
  new Vector3(
    Math.ceil(extent.x / cell) + 2,
    Math.ceil(extent.y / cell) + 2,
    Math.ceil(extent.z / cell) + 2
  )

/** The finest cell size, no finer than `finest`, whose grid still fits in MAX_CELLS. */
const fitCells = (extent: Vector3, finest: number) => {
  let cell = Math.max(finest, Math.cbrt((extent.x * extent.y * extent.z) / MAX_CELLS))
  let size = cellsAlong(extent, cell)
  while (size.x * size.y * size.z > MAX_CELLS) {
    cell *= 1.05
    size = cellsAlong(extent, cell)
  }
  return { cell, size }
}

/**
 * The density grid the blobs are summed into: its storage, and the uniforms describing how
 * it is laid over the model for the current settings (`layOut`, run before every build).
 */
export const createSnowGrid = () => {
  const uniforms = {
    origin: uniform(new Vector3()),
    cellSize: uniform(1),
    // Cells along x, y, z (whole numbers, kept as floats for the uniform).
    size: uniform(new Vector3(1, 1, 1)),
    cellCount: uniform(0),
    threshold: uniform(1),
    // Share of the surface samples that become blobs, and the blobs' nominal radius.
    activeShare: uniform(0),
    radius: uniform(0.1)
  }

  const fieldSums = new StorageBufferAttribute(new Uint32Array(MAX_CELLS), 1)
  const fieldValues = new StorageBufferAttribute(new Float32Array(MAX_CELLS), 1)

  const layOut = (modelBox: Box3, settings: SnowfallSettings, sampleDensity: number) => {
    const depth = settings.depth.value
    const wanted = blobsPerSquareMetre(depth)
    const used = Math.min(wanted, sampleDensity)

    const min = modelBox.min.clone().subScalar(largestReach(settings))
    const max = modelBox.max.clone().addScalar(largestReach(settings))
    const extent = max.clone().sub(min)
    const { cell, size } = fitCells(extent, depth / CELLS_PER_DEPTH)

    uniforms.origin.value.copy(min).subScalar(cell)
    uniforms.cellSize.value = cell
    uniforms.size.value.copy(size)
    uniforms.cellCount.value = size.x * size.y * size.z
    uniforms.threshold.value = snowThreshold(depth, used)
    uniforms.activeShare.value = used / Math.max(sampleDensity, 1e-9)
    uniforms.radius.value = depth * RADIUS_PER_DEPTH
  }

  return { uniforms, fieldSums, fieldValues, layOut }
}

export type SnowGrid = ReturnType<typeof createSnowGrid>
