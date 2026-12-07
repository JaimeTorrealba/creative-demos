import {
  Box3,
  Group,
  Mesh,
  MeshStandardMaterial,
  Texture,
  TorusGeometry,
  Vector3,
  type Material,
  type Object3D
} from 'three'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import type { WebGPURenderer } from 'three/webgpu'
import { OCCLUDER_LAYER } from './sky-maps'

/**
 * glTF loading for any `.glb` / `.gltf` the visitor brings. The Draco and Basis decoders
 * are served from public/, shared with the other demos.
 */
export const createModelLoader = (renderer: WebGPURenderer) => {
  const draco = new DRACOLoader().setDecoderPath('/draco/')
  const ktx2 = new KTX2Loader().setTranscoderPath('/basis/').detectSupport(renderer)
  const loader = new GLTFLoader().setDRACOLoader(draco).setKTX2Loader(ktx2)

  // A self-contained .glb or a .gltf with embedded buffers; external files can't be reached.
  const loadModelFromFile = async (file: File) =>
    (await loader.parseAsync(await file.arrayBuffer(), '')).scene

  const dispose = () => {
    draco.dispose()
    ktx2.dispose()
  }

  return { loadModelFromFile, dispose }
}

/**
 * The starting model: a torus standing on its rim. A plain primitive shows every part of the
 * snow at once — a rounded crest that holds it, flanks too steep to, and an inner rim that
 * the ring's top shelters until the wind slants the fall into it.
 */
export const createTorusModel = () => {
  const torus = new Mesh(
    new TorusGeometry(1, 0.38, 96, 256),
    new MeshStandardMaterial({ color: '#4b5058', roughness: 0.55, metalness: 0.1 })
  )
  return new Group().add(torus)
}

/**
 * Scales the model so its longest side is `size` and centres it on the origin, floating —
 * there is no ground. Models are expected Y-up, as glTF already is.
 */
export const fitModel = (model: Object3D, size: number) => {
  const bounds = new Box3().setFromObject(model)
  const scale = size / Math.max(...bounds.getSize(new Vector3()).toArray())
  const center = bounds.getCenter(new Vector3())
  // Scaling about the model's own origin, then shifting, keeps any position it came with.
  model.position.sub(center).multiplyScalar(scale)
  model.scale.multiplyScalar(scale)
  model.updateMatrixWorld(true)
}

/** Casts and catches the sun's shadow, and blocks falling snow (the sky maps see it). */
export const makeSnowOccluder = (model: Object3D) => {
  model.traverse((object) => {
    if (!(object instanceof Mesh)) return
    object.castShadow = true
    object.receiveShadow = true
    object.layers.enable(OCCLUDER_LAYER)
  })
}

const disposeMaterial = (material: Material) => {
  for (const value of Object.values(material)) {
    if (value instanceof Texture) value.dispose()
  }
  material.dispose()
}

export const disposeModel = (model: Object3D) => {
  model.traverse((object) => {
    if (!(object instanceof Mesh)) return
    object.geometry.dispose()
    const materials: Material[] = Array.isArray(object.material)
      ? object.material
      : [object.material]
    materials.forEach(disposeMaterial)
  })
}

const isModelFile = (file: File) => /\.(glb|gltf)$/i.test(file.name)

/** Opens the system file picker for a glTF model; resolves null if nothing was chosen. */
export const pickModelFile = () =>
  new Promise<File | null>((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.glb,.gltf'
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null))
    input.addEventListener('cancel', () => resolve(null))
    input.click()
  })

/** Lets a model file be dropped anywhere on the page. Returns the cleanup. */
export const listenForDroppedModels = (onModelFile: (file: File) => void) => {
  const allowDrop = (event: DragEvent) => event.preventDefault()
  const handleDrop = (event: DragEvent) => {
    event.preventDefault()
    const file = event.dataTransfer?.files[0]
    if (file && isModelFile(file)) onModelFile(file)
  }

  window.addEventListener('dragover', allowDrop)
  window.addEventListener('drop', handleDrop)

  return () => {
    window.removeEventListener('dragover', allowDrop)
    window.removeEventListener('drop', handleDrop)
  }
}
