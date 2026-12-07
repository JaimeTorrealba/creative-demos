import {
  atomicAdd,
  atomicLoad,
  atomicStore,
  ceil,
  clamp,
  dot,
  floor,
  float,
  Fn,
  hash,
  If,
  instanceIndex,
  int,
  Loop,
  Return,
  smoothstep,
  storage,
  uint,
  vec3
} from 'three/tsl'
import type { Node } from 'three/webgpu'
import { shapeSeed, type ShapingContext } from './seed-shaping'
import { FIXED_POINT_SCALE, MAX_CELLS, type SnowGrid } from './snow-grid'
import type { SurfaceSamples } from './surface-samples'

// How far below its surface a blob still counts, as a fraction of its radius. The body has
// to dip into the model to stay attached; any deeper and it would poke out under thin
// surfaces (a roof, a leaf).
const KEEL_PER_RADIUS = 0.35

/** Grid cell index of (x, y, z), all int nodes. */
export const cellIndexOf = (x: Node<'int'>, y: Node<'int'>, z: Node<'int'>, grid: SnowGrid) => {
  const sizeX = grid.uniforms.size.x.toInt()
  const sizeY = grid.uniforms.size.y.toInt()
  return x.add(y.mul(sizeX)).add(z.mul(sizeX).mul(sizeY))
}

/**
 * The passes around the splat that don't depend on the model: zeroing the fixed-point sums
 * before a build, and turning them into float densities after it for the mesher (and the
 * model's wet band) to read.
 */
export const createFieldPasses = (grid: SnowGrid) => {
  const sums = storage(grid.fieldSums, 'uint', MAX_CELLS).toAtomic()
  const values = storage(grid.fieldValues, 'float', MAX_CELLS)
  const cellCount = grid.uniforms.cellCount.toUint()

  const clear = Fn(() => {
    If(instanceIndex.greaterThanEqual(cellCount), () => {
      Return()
    })
    atomicStore(sums.element(instanceIndex), uint(0))
  })().compute(MAX_CELLS)

  const resolve = Fn(() => {
    If(instanceIndex.greaterThanEqual(cellCount), () => {
      Return()
    })
    const sum = atomicLoad(sums.element(instanceIndex))
    values.element(instanceIndex).assign(sum.toFloat().div(FIXED_POINT_SCALE))
  })().compute(MAX_CELLS)

  return { sums, clear, resolve }
}

/** First and last cell a blob at `centre` with `radius` can touch along one axis. */
const cellRange = (
  centre: Node<'float'>,
  radius: Node<'float'>,
  origin: Node<'float'>,
  cell: Node<'float'>,
  size: Node<'float'>
) => ({
  first: clamp(floor(centre.sub(radius).sub(origin).div(cell)), 0, size.sub(1)).toInt(),
  last: clamp(ceil(centre.add(radius).sub(origin).div(cell)), 0, size.sub(1)).toInt()
})

/**
 * One thread per surface sample: decide its blob (seed-shaping.ts) and add the blob's soft
 * field into every grid cell it covers — Real Snow's metaball, summed on the GPU.
 *
 * Each blob adds (1 − r²/R²)³ (Wyvill's soft-object kernel), cut off a little way below the
 * surface it sits on so the body stays sunk into the model without leaking underneath.
 */
export const createSplatPass = (
  samples: SurfaceSamples,
  context: ShapingContext,
  sums: ReturnType<typeof createFieldPasses>['sums']
) => {
  const positions = storage(samples.positions, 'vec4', Math.max(1, samples.count))
  const normals = storage(samples.normals, 'vec4', Math.max(1, samples.count))
  const { grid, settings } = context
  const { origin, cellSize, size, activeShare } = grid.uniforms

  return Fn(() => {
    If(instanceIndex.greaterThanEqual(uint(samples.count)), () => {
      Return()
    })

    // A random share of the samples becomes blobs, as many per m² as the depth calls for.
    const rank = hash(instanceIndex.toFloat().mul(4).add(settings.seed.mul(7919)))
    If(rank.greaterThanEqual(activeShare), () => {
      Return()
    })

    const position = positions.element(instanceIndex).xyz.toVar()
    const faceNormal = normals.element(instanceIndex).xyz.toVar()
    const blob = shapeSeed(position, faceNormal, instanceIndex, context)
    If(blob.holdsSnow.not(), () => {
      Return()
    })

    const centre = blob.centre.toVar()
    const radius = blob.radius.toVar()
    const radiusSquared = radius.mul(radius).toVar()
    const keel = radius.mul(KEEL_PER_RADIUS).toVar()
    const weight = blob.weight.toVar()
    const skyNormal = blob.skyNormal.toVar()

    const xs = cellRange(centre.x, radius, origin.x, cellSize, size.x)
    const ys = cellRange(centre.y, radius, origin.y, cellSize, size.y)
    const zs = cellRange(centre.z, radius, origin.z, cellSize, size.z)

    Loop({ start: zs.first, end: zs.last, type: 'int', condition: '<=', name: 'cz' }, ({ cz }) => {
      Loop({ start: ys.first, end: ys.last, type: 'int', condition: '<=', name: 'cy' }, ({ cy }) => {
        Loop({ start: xs.first, end: xs.last, type: 'int', condition: '<=', name: 'cx' }, ({ cx }) => {
          const point = origin.add(vec3(cx, cy, cz).mul(cellSize))
          const offset = point.sub(centre)
          const distanceSquared = dot(offset, offset)
          If(distanceSquared.lessThan(radiusSquared), () => {
            const below = smoothstep(keel.negate(), float(0), dot(offset, skyNormal))
            const falloff = float(1).sub(distanceSquared.div(radiusSquared))
            const contribution = weight.mul(falloff.mul(falloff).mul(falloff)).mul(below)
            const fixedPoint = contribution.mul(FIXED_POINT_SCALE).toUint()
            If(fixedPoint.greaterThan(uint(0)), () => {
              atomicAdd(sums.element(cellIndexOf(int(cx), int(cy), int(cz), grid)), fixedPoint)
            })
          })
        })
      })
    })
  })().compute(Math.max(1, samples.count))
}
