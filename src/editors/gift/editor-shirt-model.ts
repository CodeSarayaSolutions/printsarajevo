/** Preserve the UVs stripped from the compact GLBs of these three products. */
export function buildModelLoadChain(modelPath: string): string[] {
  if (/\/cap(?:\.glb|\/scene\.gltf)$/.test(modelPath)) return ['/bsc/cap/front-print.glb']
  if (/\/badge(?:\.glb|\/scene\.gltf)$/.test(modelPath)) return ['/gift/models/badge/face.gltf']
  const slug = modelPath.split('/').pop()?.replace(/\.glb$/, '')
  if (slug && ['shirt', 'bag'].includes(slug)) return [`/gift/models/${slug}/scene.gltf`]
  return [modelPath]
}
