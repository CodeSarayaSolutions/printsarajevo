import { deliverOrderMail } from '@/lib/order-mail'
export async function POST(request:Request){
  const key=process.env.ORDER_JOBS_SECRET
  if(!key||request.headers.get('authorization')!=='Bearer '+key)return new Response(null,{status:403})
  return Response.json({sent:await deliverOrderMail()})
}

