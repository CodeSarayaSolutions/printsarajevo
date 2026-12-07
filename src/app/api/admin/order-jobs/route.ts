import {createSupabaseAdmin} from '@/editors/bsc/lib/supabase'
import {reconcileBankartOrderPayment} from '@/lib/bankart-payment'
import {deliverOrderMail} from '@/lib/order-mail'

export async function POST(req:Request){
  const token=req.headers.get('authorization')?.replace(/^Bearer /,'')
  if(!token)return new Response(null,{status:401})
  const db=createSupabaseAdmin()
  const {data:{user},error}=await db.auth.getUser(token)
  if(error||!user)return new Response(null,{status:401})
  const role=await db.from('staff').select('user_id').eq('user_id',user.id).maybeSingle()
  if(!role.data||role.error)return new Response(null,{status:403})
  const body=await req.json().catch(()=>null)
  if(body?.action==='mail'){
    const sent=await deliverOrderMail()
    return Response.json({message:'Poslane obavijesti: '+sent})
  }
  if(body?.action==='payment'&&/^PS-[A-F0-9]{32}$/.test(body.number)){
    const status=await reconcileBankartOrderPayment(body.number)
    return Response.json({message:'Status plaćanja: '+(status||'nepoznat')})
  }
  return new Response(null,{status:400})
}

