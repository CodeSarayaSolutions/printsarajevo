import { after } from 'next/server'
import { processBankartCallback, bankartAckResponse } from '@/lib/bankart-callback'
import { deliverOrderMail } from '@/lib/order-mail'
export async function POST(req:Request){
  const url=new URL(req.url)
  const raw=await req.text()
  if(raw.length>65536)return new Response(null,{status:413})
  let payload
  try{payload=JSON.parse(raw)}catch{return new Response(null,{status:400})}
  if(!payload||typeof payload!=='object'||Array.isArray(payload))return new Response(null,{status:400})
  const result=await processBankartCallback({queryOrderNumber:url.searchParams.get('o')||'',rawBody:raw,payload,
    receivedSignature:req.headers.get('x-signature')||req.headers.get('x-bankart-signature'),
    dateHeader:req.headers.get('x-date')||req.headers.get('date')||'',requestUri:url.pathname+url.search,
    contentType:req.headers.get('content-type'),idempotencyKey:req.headers.get('x-bankart-event-id')})
  if(!result.ack)return new Response(null,{status:result.status})
  if(result.drainJobs)after(async()=>{await deliverOrderMail()})
  return bankartAckResponse()
}

