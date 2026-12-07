import { createClient } from '@supabase/supabase-js'

const products = new Set(['cup', 'bag', 'badge', 'pen', 'lighter', 'cap', 'shirt', 'hoodie', 'poster'])
function draft(request: Request) {
  const params = new URL(request.url).searchParams
  const code = params.get('code') ?? ''
  const product = params.get('product') ?? ''
  if (!products.has(product) || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(code)) return null
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  const client = createClient(url, key, { auth: { persistSession: false } })
  return { db: client.schema('printsarajevo'), code, bucket: client.storage.from('printsarajevo3d'), path: 'gift/drafts/' + product + '/' + code + '.json', product }
}

export async function GET(request: Request) {
  const target = draft(request)
  if (!target) return new Response(null, { status: 404 })
  const saved = await target.db.from('gift_drafts').select('design_data').eq('product',target.product).eq('code',target.code).maybeSingle()
  if (saved.error) return new Response(null, {status:503})
  if (saved.data) return Response.json(saved.data.design_data, {headers:{'Cache-Control':'private, no-store'}})
  if (process.env.NEXT_PUBLIC_ARTWORK_STORAGE !== 'bucket') return new Response(null,{status:404})
  const { data, error } = await target.bucket.download(target.path)
  if (error || !data) return new Response(null, { status: String(error?.statusCode) === '404' || /not found/i.test(error?.message || '') ? 404 : 503 })
  return new Response(data, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' } })
}

export async function PUT(request: Request) {
  const target = draft(request)
  if (!target || !request.body) return new Response(null, { status: 400 })
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const part = await reader.read()
    if (part.done) break
    size += part.value.length
    if (size > 32 * 1024 * 1024) { await reader.cancel(); return new Response(null, { status: 413 }) }
    chunks.push(part.value)
  }
  const bytes = Buffer.concat(chunks)
  try {
    if (JSON.parse(bytes.toString('utf8'))?.product !== target.product) return new Response(null, { status: 400 })
  } catch { return new Response(null, { status: 400 }) }
  const { error } = await target.db.from('gift_drafts').upsert({product:target.product,code:target.code,design_data:JSON.parse(bytes.toString('utf8'))})
  return new Response(null, { status: error ? 503 : 204 })
}

