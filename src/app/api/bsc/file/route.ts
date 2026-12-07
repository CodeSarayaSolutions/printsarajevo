import { createSupabaseAdmin } from '@/editors/bsc/lib/supabase'
export async function GET(request: Request) {
  const path = new URL(request.url).searchParams.get('path') || ''
  if (!/^bsc\/graphics\/[a-f0-9-]{36}-[a-zA-Z0-9_.-]+$/.test(path)) return new Response(null, { status: 404 })
  const { data, error } = await createSupabaseAdmin().storage.from('printsarajevo3d').createSignedUrl(path, 300, { download: true })
  if (error || !data) return new Response(null, { status: 404 })
  return new Response(null, { status: 307, headers: { Location: data.signedUrl, 'Cache-Control': 'private, no-store' } })
}
