import { Mesh, SkinnedMesh, Vector3, type Material, type Object3D } from 'three'

/** Glass and other see-through surfaces hold no snow; everything else visible does. */
const isSnowReceiver = (object: Object3D): object is Mesh => {
  if (!(object instanceof Mesh) || !object.visible) return false
  const materials: Material[] = Array.isArray(object.material) ? object.material : [object.material]
  return materials.some((material) => !material.transparent || material.opacity > 0.5)
}

const collectReceivers = (model: Object3D) => {
  const receivers: Mesh[] = []
  model.traverse((object) => {
    if (isSnowReceiver(object)) receivers.push(object)
  })
  return receivers
}

const countCorners = (mesh: Mesh) =>
  mesh.geometry.index ? mesh.geometry.index.count : mesh.geometry.attributes.position.count

/**
 * Every triangle of the model as world-space corners, xyz each, three corners per
 * triangle, in the model's current pose — `getVertexPosition` applies morph targets and
 * skinning. The model must already be placed (its world matrices current).
 */
export const bakeModelTriangles = (model: Object3D) => {
  const receivers = collectReceivers(model)
  const total = receivers.reduce((sum, mesh) => sum + countCorners(mesh), 0)
  const triangles = new Float32Array(total * 3)
  const vertex = new Vector3()
  let written = 0

  for (const mesh of receivers) {
    if (mesh instanceof SkinnedMesh) mesh.skeleton.update()
    const index = mesh.geometry.index
    const cornerCount = countCorners(mesh)
    for (let corner = 0; corner < cornerCount; corner++) {
      mesh.getVertexPosition(index ? index.getX(corner) : corner, vertex)
      vertex.applyMatrix4(mesh.matrixWorld).toArray(triangles, written * 3)
      written++
    }
  }

  return triangles
}
