import 'server-only'

export interface GiftProduct {
  slug: string
  name: string
  base_price: number
  model_path: string | null
}

const defaults = [
  ['cup', 'Šolja'], ['bag', 'Platnena torba'], ['badge', 'Bedž'], ['pen', 'Olovka'],
  ['lighter', 'Upaljač'], ['cap', 'Kačket'], ['shirt', 'Majica'], ['hoodie', 'Dukserica'],
  ['poster', 'Poster'],
].map(([slug, name]) => ({
  slug, name, base_price: 0, model_path: slug === 'poster' ? null : ['shirt', 'bag', 'badge'].includes(slug)
    ? `/gift/models/${slug}/scene.gltf` : `/gift/models/${slug}.glb`,
}))

export async function giftCatalog(): Promise<GiftProduct[]> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) return defaults
  const response = await fetch(`${url.replace(/\/$/, '')}/rest/v1/gift_catalog?select=slug,name,model_path,base_price&active=eq.true&order=sort_order`, {
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Accept-Profile': 'printsarajevo' },
    cache: 'no-store',
  })
  if (!response.ok) throw new Error('Katalog poklona nije dostupan.')
  return response.json()
}

