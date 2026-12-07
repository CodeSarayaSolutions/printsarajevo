import { createSupabaseAdmin } from '@/editors/bsc/lib/supabase'
import { cardEnabled } from '@/lib/shop-payments'
export async function GET(req:Request){
  const number=new URL(req.url).searchParams.get('o')
  if(!number)return Response.json({enabled:cardEnabled()})
  if(!/^PS-[A-F0-9]{32}$/.test(number))return new Response(null,{status:404})
  const {data,error}=await createSupabaseAdmin().from('orders').select('payment_status').eq('order_number',number).eq('payment_method','bankart_debit').maybeSingle()
  if(!data||error)return new Response(null,{status:404})
  return Response.json({status:data.payment_status},{headers:{'Cache-Control':'no-store'}})
}

