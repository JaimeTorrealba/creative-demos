import { BufferGeometry } from 'three'
import {
  abs,
  atomicStore,
  clamp,
  float,
  Fn,
  If,
  instanceIndex,
  int,
  normalize,
  Return,
  select,
  storage,
  uint,
  vec3,
  vec4
} from 'three/tsl'
import { IndirectStorageBufferAttribute, StorageBufferAttribute, type Node } from 'three/webgpu'
import { MAX_CELLS, type SnowGrid } from './snow-grid'
import { cellIndexOf } from './snow-splat'
import { atomicAddUint, atomicLoadUint, createIntStorage } from './tsl-shims'

// Room for the snow mesh. Typical snow uses a few percent of it.
const MAX_VERTICES = 750_000
const MAX_INDICES = 4_500_000

// The 8 corners of a cell (bit 0 = x, bit 1 = y, bit 2 = z), and its 12 edges.
const CORNERS = [
  [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0],
  [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]
]
const EDGES = [
  [0, 1], [2, 3], [4, 5], [6, 7],
  [0, 2], [1, 3], [4, 6], [5, 7],
  [0, 4], [1, 5], [2, 6], [3, 7]
]

const cornerOffset = (corner: number) =>
  vec3(CORNERS[corner][0], CORNERS[corner][1], CORNERS[corner][2])

const createMeshBuffers = () => {
  const positions = new StorageBufferAttribute(MAX_VERTICES, 4)
  const normals = new StorageBufferAttribute(MAX_VERTICES, 4)
  const indices = new StorageBufferAttribute(new Uint32Array(MAX_INDICES), 1)
  const cellVertices = new StorageBufferAttribute(new Int32Array(MAX_CELLS), 1)
  // [0] vertices used, [1] indices used.
  const counters = new StorageBufferAttribute(new Uint32Array(2), 1)
  // drawIndexedIndirect arguments: index count, instance count, first index, base vertex, first instance.
  const drawArguments = new IndirectStorageBufferAttribute(new Uint32Array([0, 1, 0, 0, 0]), 1)

  // The mesh draws straight from what the compute passes write; the GPU sets its size.
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', positions)
  geometry.setAttribute('normal', normals)
  geometry.setIndex(indices)
  geometry.setIndirect(drawArguments)

  return { positions, normals, indices, cellVertices, counters, drawArguments, geometry }
}

const splitCellIndex = (index: Node<'int'>, grid: SnowGrid) => {
  const sizeX = grid.uniforms.size.x.toInt()
  const sizeY = grid.uniforms.size.y.toInt()
  return {
    x: index.mod(sizeX).toVar(),
    y: index.div(sizeX).mod(sizeY).toVar(),
    z: index.div(sizeX.mul(sizeY)).toVar()
  }
}

/**
 * Surface Nets on the GPU, in two passes over the density grid: a vertex in every cell the
 * surface passes through (at the average of its edge crossings, lit by the field's
 * gradient), then a quad across every grid edge that crosses the surface. Both append into
 * compact buffers with atomic counters, and a last pass hands the index count to the draw.
 */
export const createSnowMesher = (grid: SnowGrid) => {
  const buffers = createMeshBuffers()
  const values = storage(grid.fieldValues, 'float', MAX_CELLS).toReadOnly()
  const positions = storage(buffers.positions, 'vec4', MAX_VERTICES)
  const normals = storage(buffers.normals, 'vec4', MAX_VERTICES)
  const indices = storage(buffers.indices, 'uint', MAX_INDICES)
  const cellVertices = createIntStorage(buffers.cellVertices, MAX_CELLS)
  const counters = storage(buffers.counters, 'uint', 2).toAtomic()
  const drawArguments = storage(buffers.drawArguments, 'uint', 5)
  const { origin, cellSize, size, cellCount, threshold } = grid.uniforms

  const valueAt = (x: Node<'int'>, y: Node<'int'>, z: Node<'int'>) =>
    values.element(cellIndexOf(x, y, z, grid)).sub(threshold)

  const resetCounters = Fn(() => {
    atomicStore(counters.element(0), uint(0))
    atomicStore(counters.element(1), uint(0))
  })().compute(1)

  const placeVertices = Fn(() => {
    If(instanceIndex.greaterThanEqual(cellCount.toUint()), () => {
      Return()
    })
    const index = instanceIndex.toInt().toVar()
    cellVertices.element(index).assign(int(-1))

    const { x, y, z } = splitCellIndex(index, grid)
    const onFarSide = x
      .greaterThanEqual(size.x.toInt().sub(1))
      .or(y.greaterThanEqual(size.y.toInt().sub(1)))
      .or(z.greaterThanEqual(size.z.toInt().sub(1)))
    If(onFarSide, () => {
      Return()
    })

    const corner = CORNERS.map(([cx, cy, cz]) => valueAt(x.add(cx), y.add(cy), z.add(cz)).toVar())
    const inside = corner.map((value) => select(value.greaterThan(0), float(1), float(0)))
    const insideCount = inside.reduce((sum, flag) => sum.add(flag), float(0))
    If(insideCount.equal(0).or(insideCount.equal(8)), () => {
      Return()
    })

    let crossingSum: Node<'vec3'> = vec3(0)
    let crossings: Node<'float'> = float(0)
    for (const [from, to] of EDGES) {
      const crosses = abs(inside[from].sub(inside[to]))
      const difference = corner[from].sub(corner[to])
      const safeDifference = select(abs(difference).greaterThan(1e-9), difference, float(1))
      const t = clamp(corner[from].div(safeDifference), 0, 1)
      const start = cornerOffset(from)
      const crossing = start.add(cornerOffset(to).sub(start).mul(t))
      crossingSum = crossingSum.add(crossing.mul(crosses))
      crossings = crossings.add(crosses)
    }

    // Density rises into the snow, so the outward normal is down its gradient.
    const sumOf = (indicesOf: number[]) => indicesOf.reduce<Node<'float'>>((sum, i) => sum.add(corner[i]), float(0))
    const gradient = vec3(
      sumOf([1, 3, 5, 7]).sub(sumOf([0, 2, 4, 6])),
      sumOf([2, 3, 6, 7]).sub(sumOf([0, 1, 4, 5])),
      sumOf([4, 5, 6, 7]).sub(sumOf([0, 1, 2, 3]))
    )

    const slot = atomicAddUint(counters.element(0), uint(1))
    If(slot.lessThan(uint(MAX_VERTICES)), () => {
      const local = crossingSum.div(crossings)
      positions.element(slot).assign(vec4(origin.add(vec3(x, y, z).add(local).mul(cellSize)), 1))
      normals.element(slot).assign(vec4(normalize(gradient.negate()), 0))
      cellVertices.element(index).assign(slot.toInt())
    })
  })().compute(MAX_CELLS)

  const strides = [int(1), size.x.toInt(), size.x.toInt().mul(size.y.toInt())]

  // The grid edge leaving this point along `axis` joins the four cells around it. Their
  // order (u, v cyclic after the axis) faces the quad outward when this end is inside.
  const quadAcross = (index: Node<'int'>, axis: number, lowInside: Node<'bool'>) => {
    const u = strides[(axis + 1) % 3]
    const v = strides[(axis + 2) % 3]
    const a = cellVertices.element(index).toVar()
    const b = cellVertices.element(index.sub(u)).toVar()
    const c = cellVertices.element(index.sub(u).sub(v)).toVar()
    const d = cellVertices.element(index.sub(v)).toVar()
    const highInside = values.element(index.add(strides[axis])).greaterThan(threshold)
    const isNeeded = lowInside
      .xor(highInside)
      .and(a.greaterThanEqual(0))
      .and(b.greaterThanEqual(0))
      .and(c.greaterThanEqual(0))
      .and(d.greaterThanEqual(0))
      .toVar()
    const corners = [
      a,
      select(lowInside, b, c),
      select(lowInside, c, b),
      a,
      select(lowInside, c, d),
      select(lowInside, d, c)
    ]
    return { isNeeded, corners }
  }

  // Up to three quads per grid point. They are reserved with one atomicAdd for all of them:
  // one atomic per quad (three identical calls in a thread) lost most of the z-axis quads.
  const stitchQuads = Fn(() => {
    If(instanceIndex.greaterThanEqual(cellCount.toUint()), () => {
      Return()
    })
    const index = instanceIndex.toInt().toVar()
    const { x, y, z } = splitCellIndex(index, grid)
    const outOfRange = x
      .lessThan(1)
      .or(y.lessThan(1))
      .or(z.lessThan(1))
      .or(x.greaterThanEqual(size.x.toInt().sub(1)))
      .or(y.greaterThanEqual(size.y.toInt().sub(1)))
      .or(z.greaterThanEqual(size.z.toInt().sub(1)))
    If(outOfRange, () => {
      Return()
    })

    const lowInside = values.element(index).greaterThan(threshold).toVar()
    const quads = [0, 1, 2].map((axis) => quadAcross(index, axis, lowInside))
    const quadCount = quads.reduce<Node<'uint'>>(
      (sum, quad) => sum.add(select(quad.isNeeded, uint(1), uint(0))),
      uint(0)
    )
    const indexCount = quadCount.mul(uint(6)).toVar()
    If(indexCount.equal(uint(0)), () => {
      Return()
    })

    const first = atomicAddUint(counters.element(1), indexCount)
    If(first.add(indexCount).greaterThan(uint(MAX_INDICES)), () => {
      Return()
    })

    const next = first.toVar()
    for (const quad of quads) {
      If(quad.isNeeded, () => {
        quad.corners.forEach((vertex, offset) =>
          indices.element(next.add(uint(offset))).assign(vertex.toUint())
        )
        next.addAssign(uint(6))
      })
    }
  })().compute(MAX_CELLS)

  const handIndexCountToDraw = Fn(() => {
    // select, not min: min() is only typed for floats. The cap is the same.
    const indicesUsed = atomicLoadUint(counters.element(1)).toVar()
    const cap = uint(MAX_INDICES)
    drawArguments.element(0).assign(select(indicesUsed.lessThan(cap), indicesUsed, cap))
    drawArguments.element(1).assign(uint(1))
  })().compute(1)

  const passes = [resetCounters, placeVertices, stitchQuads, handIndexCountToDraw]

  return { geometry: buffers.geometry, passes }
}
