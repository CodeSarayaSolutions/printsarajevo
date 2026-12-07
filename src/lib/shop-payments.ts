import 'server-only'
import { createSupabaseAdmin } from '@/editors/bsc/lib/supabase'
import { buildBankartUrls, createBankartDebitTransaction, getBankartConfig } from './bankart'
export function cardEnabled(){
  if(process.env.BANKART_ENABLED!=='true')return false
  try {getBankartConfig();return true} catch{return false}
}

// Persist the reference before contacting the provider. A double click or a retry
// after a timeout must never initiate a second debit for the same order.
export async function startCardPayment(number:string){
  const db=createSupabaseAdmin()
  const {data:order,error}=await db.from('orders').select('id,customer,total,payment_status,payment_reference,payment_redirect').eq('order_number',number).eq('payment_method','bankart_debit').single()
  if(error||!order)throw Error('Narudžba nije dostupna.')
  const resultUrl='/checkout/result?o='+encodeURIComponent(number)
  if(order.payment_reference)return order.payment_status==='pending'&&order.payment_redirect?order.payment_redirect:resultUrl
  const {data:claim,error:claimError}=await db.from('orders').update({payment_reference:number}).eq('id',order.id).is('payment_reference',null).select('id').maybeSingle()
  if(claimError)throw Error('Plaćanje nije dostupno.')
  if(!claim)return resultUrl
  const c=order.customer
  const [firstName,...last]=String(c.name).split(/\s+/)
  try{
    const init=await createBankartDebitTransaction({merchantTransactionId:number,amount:Number(order.total).toFixed(2),currency:'BAM',
      ...buildBankartUrls(number),description:'Print Sarajevo '+number,
      customer:{firstName,lastName:last.join(' '),billingAddress1:c.address||'N/A',billingCity:c.city||'Sarajevo',billingPostcode:c.postal_code||'71000',billingCountry:'BA',email:c.email}})
    const redirect=init.redirectUrl||init.redirect_url
    if(typeof redirect==='string'&&/^https:\/\//i.test(redirect)){
      await db.from('orders').update({payment_redirect:redirect}).eq('id',order.id)
      return redirect
    }
  }catch{ /* The gateway may already hold the debit. Keep its stable reference for reconciliation. */ }
  return resultUrl
}

