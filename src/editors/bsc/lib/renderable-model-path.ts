export function resolveModelKey(path?: string | null) { return path || '/bsc/shirt/scene.gltf' }
export function resolveRenderableModelPath(path?: string | null) {
  if (path === '/bsc/badge/scene.gltf') return '/gift/models/badge/face.gltf'
  return path === '/bsc/cap/scene.gltf' ? '/bsc/cap/front-print.glb' : resolveModelKey(path)
}
export function resolveFallbackModelPath(_path?: string | null): string | null { return null }
