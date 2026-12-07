export const modelNames: Record<string, string> = {shirt:'Majica', hoodie:'Dukserica', cup:'Šolja', cap:'Kačket', bag:'Torba', badge:'Bedž', pen:'Olovka', lighter:'Upaljač'}
export interface EditorProduct { id: string; name: string; price: number; color: string; zoomEditor: number; isActive: boolean }
export async function fetchProductByModelPath(path: string): Promise<EditorProduct | null> {
  const slug = Object.keys(modelNames).find(key => path === `/bsc/${key}/scene.gltf`)
  if (!slug) return null
  if (process.env.NEXT_PUBLIC_SUPABASE_URL) {
    const response = await fetch('/api/bsc/products?slug=' + slug).catch(() => null)
    if (response?.ok) { const row = await response.json(); if (row) return row }
  }
  return { id: slug, name: modelNames[slug], color: '#ffffff', zoomEditor: 1, price: 0, isActive: true }
}
