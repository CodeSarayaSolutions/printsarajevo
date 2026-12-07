import { createSupabaseAdmin } from '@/editors/bsc/lib/supabase'
export async function GET(request: Request) {
  const slug = new URL(request.url).searchParams.get('slug')
  const {data,error} = await createSupabaseAdmin().from('bsc_models').select('*').eq('slug',slug).maybeSingle()
  if (error) return Response.json(null, { status: 503 })
  return Response.json(data && { id:data.id, name:data.name, price:data.price, color:data.color, zoomEditor:data.zoom, isActive:true })
}
