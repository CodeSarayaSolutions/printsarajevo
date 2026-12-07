import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'

export function configureGltfLoader(loader: GLTFLoader) {
  loader.setMeshoptDecoder(MeshoptDecoder)
}
