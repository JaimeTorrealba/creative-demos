import { Triangle, Vector3, type Object3D } from 'three'
import { StorageBufferAttribute } from 'three/webgpu'
import { bakeModelTriangles } from './model-triangles'
import { createRandom } from './snow-settings'

// Points spread over the whole model, whatever its size. The snow uses the share of them its
// depth calls for, so this caps how dense the blobs can get on very large or very thin snow.
const TARGET_SAMPLES = 262_144

/**
 * Points spread evenly over every triangle of the model, with their face normals — the only
 * part of the build done on the CPU, once per model. Every slider afterwards works on these
 * on the GPU (snow-splat.ts) without coming back here.
 *
 * Returns the samples as GPU storage buffers (xyz + w padding), their count, and the
 * model's surface area, which gives the sample density.
 */
export const createSurfaceSamples = (model: Object3D) => {
  const triangles = bakeModelTriangles(model)
  const triangle = new Triangle()
  const normal = new Vector3()
  const point = new Vector3()
  const random = createRandom(7)

  let area = 0
  for (let first = 0; first < triangles.length; first += 9) {
    triangle.a.fromArray(triangles, first)
    triangle.b.fromArray(triangles, first + 3)
    triangle.c.fromArray(triangles, first + 6)
    area += triangle.getArea()
  }

  const perSquareMetre = TARGET_SAMPLES / Math.max(area, 1e-9)
  const positions: number[] = []
  const normals: number[] = []

  for (let first = 0; first < triangles.length; first += 9) {
    triangle.a.fromArray(triangles, first)
    triangle.b.fromArray(triangles, first + 3)
    triangle.c.fromArray(triangles, first + 6)
    triangle.getNormal(normal)

    // Whole samples for the face's share, plus one more by chance.
    const expected = triangle.getArea() * perSquareMetre
    const count = Math.floor(expected) + (random() < expected % 1 ? 1 : 0)
    for (let sample = 0; sample < count; sample++) {
      // Uniform point in the triangle (square-root barycentric trick).
      const r1 = Math.sqrt(random())
      const r2 = random()
      point
        .copy(triangle.a)
        .multiplyScalar(1 - r1)
        .addScaledVector(triangle.b, r1 * (1 - r2))
        .addScaledVector(triangle.c, r1 * r2)
      positions.push(point.x, point.y, point.z, 0)
      normals.push(normal.x, normal.y, normal.z, 0)
    }
  }

  const count = positions.length / 4
  // GPU buffers can't be empty: a model with no surface gets one unused placeholder.
  if (count === 0) {
    positions.push(0, 0, 0, 0)
    normals.push(0, 1, 0, 0)
  }
  return {
    positions: new StorageBufferAttribute(new Float32Array(positions), 4),
    normals: new StorageBufferAttribute(new Float32Array(normals), 4),
    count,
    density: count / Math.max(area, 1e-9)
  }
}

export type SurfaceSamples = ReturnType<typeof createSurfaceSamples>
