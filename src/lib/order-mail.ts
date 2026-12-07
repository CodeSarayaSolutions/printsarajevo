import 'server-only'
import nodemailer from 'nodemailer'
import { createSupabaseAdmin } from '@/editors/bsc/lib/supabase'

export async function deliverOrderMail() {
  if (!process.env.SMTP_HOST || !process.env.SMTP_FROM) return 0
  const client=createSupabaseAdmin()
  const {data:jobs,error}=await client.rpc('claim_mail',{p_count:6})
  if(error)throw Error('Obavijesti nisu dostupne.')
  const smtp=nodemailer.createTransport({
    host:process.env.SMTP_HOST,port:Number(process.env.SMTP_PORT||465),secure:(process.env.SMTP_PORT||'465')==='465',
    auth:process.env.SMTP_USER?{user:process.env.SMTP_USER,pass:process.env.SMTP_PASS}:undefined,
    connectionTimeout:10000,socketTimeout:15000,
  })
  let sent=0
  for(const job of jobs??[]){
    try{
      const {data:o,error:readError}=await client.from('orders').select('order_number,customer,total,shipping,discount,payment_method,pickup_address,order_items(title,quantity,unit_price)').eq('id',job.order_id).single()
      if(readError||!o)continue
      const to=job.recipient==='staff'?process.env.ORDER_NOTIFY_EMAIL:o.customer.email
      if(!to)continue
      const text=[o.payment_method==='inquiry'?'Primili smo vaš upit.':'Primili smo vašu narudžbu.',o.order_number,
        ...o.order_items.map(i=>i.quantity+' × '+i.title+' · '+(i.unit_price?i.unit_price+' KM':'Na upit')),
        'Dostava: '+o.shipping+' KM', 'Popust: '+o.discount+' KM', o.total===null?'Cijena na upit':'Ukupno: '+o.total+' KM',
        o.pickup_address?'Preuzimanje: '+o.pickup_address:[o.customer.address,o.customer.postal_code,o.customer.city].join(', '),
        ...(job.recipient==='staff'?[o.customer.name,o.customer.email,o.customer.phone,o.customer.note]:[]),
      ].filter(Boolean).join('\n')
      await smtp.sendMail({from:process.env.SMTP_FROM,to:{name:'',address:to},subject:'Print Sarajevo · '+o.order_number,text,
        messageId:'<'+job.id+'@printsarajevo.local>'})
      const result=await client.from('order_mail').update({sent_at:new Date().toISOString()}).eq('id',job.id).eq('attempts',job.attempts)
      if(!result.error)sent++
    }catch{ /* A failed job becomes available when its lease expires. */ }
  }
  return sent
}

