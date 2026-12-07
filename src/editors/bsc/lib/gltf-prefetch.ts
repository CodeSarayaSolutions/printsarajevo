import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { getDracoDecoderPath, isSafari } from '@/editors/bsc/lib/browser'

const dracoLoader = new DRACOLoader()
dracoLoader.setDecoderPath(getDracoDecoderPath())
if (typeof window !== 'undefined') {
  dracoLoader.setDecoderConfig({ type: isSafari() ? 'js' : 'wasm' })
}

const gltfLoader = new GLTFLoader()
gltfLoader.setDRACOLoader(dracoLoader)

const prefetched = new Set<string>()

export function prefetchGltf(url: string) {
  if (typeof window === 'undefined' || prefetched.has(url)) return Promise.resolve()
  prefetched.add(url)
  return new Promise<void>((resolve) => {
    gltfLoader.load(
      url,
      () => resolve(),
      undefined,
      (err) => {
        console.warn('[gltf-prefetch]', url, err)
        resolve()
      },
    )
  })
}

export { gltfLoader, dracoLoader }
