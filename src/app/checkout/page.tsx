'use client'
import { useEffect, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { listCartItems, removeCartItem, type CartItem } from '@/lib/cart'
import { shopClient, shopHeaders, ownerSession, money } from '@/lib/shop-client'

type Quote = { lines: {title:string; quantity:number; unit_price:number}[]; subtotal:number; shipping:number; discount:number; total:number|null; quote:boolean }
const emptyContact = {name:'',email:'',phone:'',address:'',postal_code:'',city:'',note:''}

export default function Checkout() {
  const [items,setItems]=useState<CartItem[]>([])
  const [loaded,setLoaded]=useState(false)
  const [contact,setContact]=useState(emptyContact)
  const [delivery,setDelivery]=useState('delivery')
  const [pickup,setPickup]=useState('')
  const [card,setCard]=useState(false)
  const [payment,setPayment]=useState('cod')
  const [coupon,setCoupon]=useState('')
  const [quote,setQuote]=useState<Quote|null>(null)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [receipt,setReceipt]=useState('')
  const db=shopClient()
  useEffect(()=>{
    let active=true
    async function load(){
      const rows=await listCartItems()
      if(!active)return
      setItems(rows)
      if(!db)return
      const paymentOptions=await fetch('/api/payments/bankart/status').then(r=>r.json()).catch(()=>({enabled:false}))
      if(active)setCard(paymentOptions.enabled===true)
      const settings=await db.from('shop_settings').select('pickup_address').eq('id',1).maybeSingle()
      if(active)setPickup(settings.data?.pickup_address || '')
      const session=await ownerSession()
      if(!session || !active)return
      const {data}=await db.from('profiles').select('*').eq('user_id',session.user.id).maybeSingle()
      if(active)setContact({...emptyContact,name:data?.full_name || session.user.user_metadata.full_name || '',email:session.user.email || '',phone:data?.phone || '',address:data?.address || '',postal_code:data?.postal_code || '',city:data?.city || ''})
    }
    load().catch(()=>active&&setError('Učitavanje korpe nije uspjelo.')).finally(()=>active&&setLoaded(true))
    return ()=>{active=false}
  },[db])
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    if(busy)return
    setBusy(true);setError('')
    try {
      const key='ps-order-'+items.map(i=>i.id).sort().join('-')
      let id=sessionStorage.getItem(key)
      if(!id){id=crypto.randomUUID();sessionStorage.setItem(key,id)}
      const response=await fetch('/api/checkout',{method:'POST',headers:{'Content-Type':'application/json',...await shopHeaders()},body:JSON.stringify({
        id,items:quote?items:items.map(({editor,quantity,design})=>{
          const d=design as {product?:string;modelPath?:string;customization?:{productType?:string}}
          return {editor,quantity,design:{product:d.product,modelPath:d.modelPath,customization:{productType:d.customization?.productType}}}
        }),delivery,customer:contact,coupon,payment,submit:!!quote,expected:quote?.total??null,
      })})
      const result=await response.json()
      if(!response.ok){if(response.status===409)setQuote(null);throw Error(result.error || 'Pokušaj ponovo.')}
      if(!quote){setQuote(result);return}
      setReceipt(result.number)
      const cleanup=await Promise.allSettled(items.map(i=>removeCartItem(i.id)))
      if(cleanup.every(r=>r.status==='fulfilled'))sessionStorage.removeItem(key)
      if(result.redirect)location.assign(result.redirect)
    }catch(e){setError(e instanceof Error?e.message:'Slanje nije uspjelo. Korpa je sačuvana.')}
    finally{setBusy(false)}
  }
  const errorMessage=error&&<p role="alert" className="error-text">{error}</p>
  if(receipt)return <main className="content-page"><h1>{quote?.quote?'Upit je zaprimljen.':'Narudžba je zaprimljena.'}</h1><section className="panel"><p>Broj potvrde <strong>{receipt}</strong></p>{errorMessage}<Link className="text-link" href="/proizvodi">Nazad na proizvode</Link></section></main>
  return <main className="content-page"><h1>Završi narudžbu.</h1>{errorMessage}
    {!loaded?<p>Učitavanje…</p>:!items.length?<Link href="/korpa">Otvori korpu</Link>:<div className="split">
    <form className="panel formstack" onSubmit={submit} onChange={()=>setQuote(null)}>
      <h2>Kontakt i dostava</h2>
      {([['name','Ime i prezime'],['email','E-mail'],['phone','Telefon']] as const).map(([key,label])=><label key={key}>{label}<input required type={key==='email'?'email':key==='phone'?'tel':'text'} value={contact[key]} onChange={e=>setContact({...contact,[key]:e.target.value})}/></label>)}
      <label>Način preuzimanja<select value={delivery} onChange={e=>setDelivery(e.target.value)}><option value="delivery">Dostava na adresu</option>{pickup&&<option value="pickup">Preuzimanje · {pickup}</option>}</select></label>
      {delivery==='delivery'&&([['address','Ulica i broj'],['postal_code','Poštanski broj'],['city','Grad']] as const).map(([key,label])=><label key={key}>{label}<input required value={contact[key]} onChange={e=>setContact({...contact,[key]:e.target.value})}/></label>)}
      {card&&<label>Plaćanje<select value={payment} onChange={e=>setPayment(e.target.value)}><option value="cod">Pri preuzimanju</option><option value="bankart_debit">Karticom</option></select></label>}
      <label>Napomena<textarea value={contact.note} maxLength={1000} onChange={e=>setContact({...contact,note:e.target.value})}/></label>
      <label>Kupon (opcionalno)<input value={coupon} maxLength={40} onChange={e=>setCoupon(e.target.value)}/></label>
      {!db&&<p>Narudžbe će biti dostupne nakon povezivanja prodavnice.</p>}
      <button className="acid action" disabled={busy||!db}>{busy?'Obrada…':quote?(quote.quote?'Potvrdi upit':'Potvrdi narudžbu'):'Provjeri narudžbu'}</button>
    </form>
    <section className="panel formstack"><h2>Pregled narudžbe</h2>{items.map((i,k)=><p key={i.id}>{i.quantity} × {quote?.lines[k]?.title||i.title}</p>)}
    {quote&&<><p>Artikli · {money(quote.subtotal)}</p><p>Dostava · {money(quote.shipping)}</p>{quote.discount>0&&<p>Popust · {money(quote.discount)}</p>}
      <strong>{quote.total===null?'Cijena na upit':money(quote.total)}</strong><p>{quote.quote?'Poslat ćemo ponudu za potvrdu cijene.':payment==='bankart_debit'?'Plaćanje karticom putem Bankarta.':'Plaćanje pri preuzimanju.'}</p></>}
    <Link className="text-link" href="/korpa">Uredi korpu</Link></section></div>}</main>
}

