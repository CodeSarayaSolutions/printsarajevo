import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { configureGltfLoader } from '@/editors/gift/gltf-prefetch'
import {
  classifyGltfLoadError,
  logEditorModelError,
  type ClassifiedEditorError,
  type EditorModelErrorSource,
} from '@/editors/gift/editor-model-errors'

export type ModelLoadStatus = 'idle' | 'loading' | 'ready' | 'exhausted'

export interface ModelLoadState {
  status: ModelLoadStatus
  scene: THREE.Object3D | null
  activeUrl: string | null
  attemptIndex: number
  attempts: string[]
  lastError: ClassifiedEditorError | null
  errors: ClassifiedEditorError[]
}

function sourceForUrl(url: string): EditorModelErrorSource {
  if (url.startsWith('/')) return 'local_gltf'
  if (url.includes('giftshop-editor') || url.includes('.glb')) return 'bucket_glb'
  return 'remote_url'
}

export function loadGltfSceneAsync(url: string): Promise<THREE.Object3D> {
  return new Promise((resolve, reject) => {
    const loader = new GLTFLoader()
    configureGltfLoader(loader)
    loader.load(
      url,
      gltf => resolve(gltf.scene),
      undefined,
      err => reject(err instanceof Error ? err : new Error(String(err)))
    )
  })
}

/**
 * Try each URL in order (local GLTF → bucket GLB → …). Stops on first success.
 */
export function useGltfSceneChain(urls: string[], retryToken = 0): ModelLoadState {
  const [state, setState] = useState<ModelLoadState>({
    status: 'idle',
    scene: null,
    activeUrl: null,
    attemptIndex: 0,
    attempts: urls,
    lastError: null,
    errors: [],
  })

  const urlsKey = `${retryToken}\0${urls.join('\0')}`
  const generationRef = useRef(0)

  useEffect(() => {
    if (!urls.length) {
      setState({
        status: 'exhausted',
        scene: null,
        activeUrl: null,
        attemptIndex: 0,
        attempts: [],
        lastError: classifyGltfLoadError(new Error('No model URLs configured'), '', 'local_gltf'),
        errors: [],
      })
      return
    }

    const generation = ++generationRef.current
    setState(prev => ({
      ...prev,
      status: 'loading',
      scene: null,
      activeUrl: null,
      attemptIndex: 0,
      attempts: urls,
      lastError: null,
      errors: [],
    }))

    let cancelled = false

    ;(async () => {
      const collected: ClassifiedEditorError[] = []

      for (let i = 0; i < urls.length; i++) {
        if (cancelled || generation !== generationRef.current) return

        const url = urls[i]
        setState(prev => ({
          ...prev,
          status: 'loading',
          attemptIndex: i,
          activeUrl: url,
        }))

        try {
          const scene = await loadGltfSceneAsync(url)
          if (cancelled || generation !== generationRef.current) return

          if (process.env.NODE_ENV === 'development') {
            console.debug('[editor-3d] model loaded', url)
          }

          setState({
            status: 'ready',
            scene,
            activeUrl: url,
            attemptIndex: i,
            attempts: urls,
            lastError: null,
            errors: collected,
          })
          return
        } catch (raw) {
          const classified = classifyGltfLoadError(raw, url, sourceForUrl(url))
          collected.push(classified)
          logEditorModelError(classified, `model-load-attempt-${i + 1}/${urls.length}`)
        }
      }

      if (cancelled || generation !== generationRef.current) return

      setState({
        status: 'exhausted',
        scene: null,
        activeUrl: null,
        attemptIndex: urls.length,
        attempts: urls,
        lastError: collected[collected.length - 1] ?? null,
        errors: collected,
      })
    })()

    return () => {
      cancelled = true
    }
  }, [urlsKey, urls])

  return state
}
