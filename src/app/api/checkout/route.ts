import { after } from 'next/server'
import { cardEnabled, startCardPayment } from '@/lib/shop-payments'
import { deliverOrderMail } from '@/lib/order-mail'
import { createHash } from 'node:crypto'
import { createSupabaseAdmin } from '@/editors/bsc/lib/supabase'

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const fail = (error: string, status: number) => Response.json({ error }, { status })
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Provjerite podatke.')
  return value as Record<string, unknown>
}
function lineFrom(value: unknown, submit: boolean) {
  const item = record(value)
  const design = record(item.design)
  let sku: string
  switch (item.editor) {
    case 'majice': sku = 'majice/shirt'; break
    case 'gift': sku = 'gift/' + design.product; break
    case 'poster': sku = 'gift/poster'; break
    case 'bsc': {
      const model = /^\/bsc\/([a-z]+)\/scene\.gltf$/.exec(String(design.modelPath))
      if (!model) throw Error('Nepoznat model.')
      sku = 'bsc/' + model[1]
      break
    }
    case 'print': sku = 'print/' + record(design.customization).productType; break
    default: throw Error('Nepoznat proizvod.')
  }
  if (!/^[a-z]+\/[a-z]+$/.test(sku) || !Number.isInteger(item.quantity) || Number(item.quantity)<1 || Number(item.quantity)>999)
    throw Error('Provjerite proizvod i količinu.')
  return { sku, quantity: Number(item.quantity), ...(submit && { artwork: { editor:item.editor, design, preview: typeof item.preview === 'string' ? item.preview : null } }) }
}

export async function POST(request: Request) {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY)
    return fail('Narudžbe će biti dostupne nakon povezivanja prodavnice. Dizajn je sačuvan u korpi.',503)
  const reader=request.body?.getReader()
  if (!reader) return fail('Nedostaju podaci.',400)
  const chunks: Uint8Array[]=[]
  let bytes=0
  try {
    for (;;) {
      const part=await reader.read()
      if (part.done) break
      bytes+=part.value.length
      if(bytes>40*1024*1024) { await reader.cancel(); return fail('Narudžba prelazi 40 MB. Smanjite datoteke.',413) }
      chunks.push(part.value)
    }
    const body=record(JSON.parse(Buffer.concat(chunks).toString('utf8')))
    const submit=body.submit===true
    if (!uuid.test(String(body.id)) || !Array.isArray(body.items) || !body.items.length || body.items.length>100)
      return fail('Provjerite korpu.',400)
    const items=body.items.map(i=>lineFrom(i,submit))
    const db=createSupabaseAdmin()
    let userId: string | null=null
    const authorization=request.headers.get('authorization')
    if (authorization) {
      const {data,error}=await db.auth.getUser(authorization.replace(/^Bearer /,''))
      if(error || !data.user) return fail('Prijavite se ponovo.',401)
      userId=data.user.id
    }
    const fields=record(body.customer || {})
    const customer=Object.fromEntries(['name','email','phone','address','postal_code','city','note'].map(k=>[k,String(fields[k]??'').trim()]))
    const delivery=body.delivery
    if (delivery!=='delivery' && delivery!=='pickup') return fail('Odaberite način dostave.',400)
    if (submit && (!customer.name || !customer.phone || customer.email.length>254 || !/^[a-z0-9.!#$%&'*+/=?^_{}|~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(customer.email) ||
        (delivery==='delivery' && (!customer.city || !customer.address || !customer.postal_code)) ||
        Object.values(customer).some(v=>v.length>1000))) return fail('Provjerite kontakt i adresu.',400)
    const coupon=String(body.coupon??'').trim().toUpperCase()
    const payment=body.payment??'cod'
    if(payment!=='cod' && (payment!=='bankart_debit' || !cardEnabled())) return fail('Odaberite dostupan način plaćanja.',400)
    const hash=createHash('sha256').update(JSON.stringify([userId,customer,delivery,coupon,payment,items])).digest('hex')
    const expected=body.expected
    if(submit && expected!==null && (typeof expected!=='number' || !Number.isFinite(expected))) return fail('Potvrdite iznos.',400)
    const {data,error}=await db.rpc('checkout',{p_user:userId,p_request:body.id,p_hash:hash,p_customer:customer,
      p_delivery:delivery,p_coupon:coupon,p_items:items,p_submit:submit,p_expected:expected??null,p_payment:payment})
    if(error) return error.code==='P0001' ? fail(error.message,409) : fail('Narudžba nije potvrđena. Pokušajte ponovo.',503)
    if(submit && !data.quote && payment==='bankart_debit'){
      const redirect=await startCardPayment(data.number)
      return Response.json({...data,redirect},{headers:{'Cache-Control':'no-store'}})
    }
    if(submit)after(async()=>{await deliverOrderMail()})
    return Response.json(data,{headers:{'Cache-Control':'no-store'}})
  } catch { return fail('Podaci nisu ispravni ili usluga trenutno nije dostupna.',400) }
}

