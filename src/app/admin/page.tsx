'use client'
import { useEffect, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { shopClient, shopHeaders, orderStatuses, money } from '@/lib/shop-client'

type Tab='orders'|'catalog'|'people'|'messages'|'coupons'|'settings'
const tabs:Record<Tab,string>={orders:'Narudžbe',catalog:'Proizvodi',people:'Kupci',messages:'Upiti',coupons:'Kuponi',settings:'Postavke'}
type Row={id:string;label:string;detail:string;slug?:string;price?:number;active?:boolean;status?:string;source?:'gift_catalog'|'bsc_models'|'standard_products'}
type Detail={payment_status:string;customer:Record<string,string>;pickup_address:string|null;payment_method:string;subtotal:number;shipping:number;discount:number;total:number|null;order_items:{id:string;title:string;quantity:number;unit_price:number}[];order_events:{status:string;changed_at:string}[]}
export default function Admin(){
  const db=shopClient()
  const [access,setAccess]=useState<'loading'|'login'|'denied'|'staff'>('loading')
  const [tab,setTab]=useState<Tab>('orders')
  const [rows,setRows]=useState<Row[]>([])
  const [selected,setSelected]=useState('')
  const [detail,setDetail]=useState<Detail|null>(null)
  const [revision,setRevision]=useState(0)
  const [offset,setOffset]=useState(0)
  const [message,setMessage]=useState('')
  const [busy,setBusy]=useState(false)
  const [loading,setLoading]=useState(false)
  const [fee,setFee]=useState('')
  const [pickup,setPickup]=useState('')
  useEffect(()=>{
    if(!db){setAccess('login');return}
    let active=true
    let generation=0
    const {data}=db.auth.onAuthStateChange((_event,session)=>{
      const attempt=++generation
      if(!session){setAccess('login');setRows([]);setDetail(null);return}
      // Run outside the auth event callback so the refreshed session is available.
      setTimeout(async()=>{const {data,error}=await db.rpc('is_staff')
        if(active&&attempt===generation)setAccess(data&&!error?'staff':'denied')},0)
    })
    return ()=>{active=false;data.subscription.unsubscribe()}
  },[db])
  useEffect(()=>{
    if(access!=='staff'||!db)return
    let active=true
    const client=db
    async function load(){
      setLoading(true)
      const end=offset+29
      let next:Row[]=[]
      if(tab==='orders'){
        const {data,error}=await client.from('orders').select('id,order_number,status,total,customer,created_at').order('created_at',{ascending:false}).range(offset,end)
        if(error)throw error
        next=data.map(o=>({id:o.id,label:o.order_number,status:o.status,detail:[o.customer.name,new Date(o.created_at).toLocaleDateString('bs-BA'),o.total===null?'Na upit':money(o.total)].join(' · ')}))
      }else if(tab==='people'){
        const {data,error}=await client.from('profiles').select('*').order('created_at',{ascending:false}).range(offset,end)
        if(error)throw error
        next=data.map(o=>({id:o.user_id,label:o.full_name||'Kupac',detail:[o.phone,o.address,o.postal_code,o.city].filter(Boolean).join(' · ')}))
      }else if(tab==='messages'){
        const {data,error}=await client.from('inquiries').select('id,kind,customer_name,email,company,message,created_at').order('created_at',{ascending:false}).range(offset,end)
        if(error)throw error
        next=data.map(o=>({id:o.id,label:o.company||o.customer_name,detail:[o.email,o.message].join(' · ')}))
      }else if(tab==='catalog'){
        const [gift,bsc,standard]=await Promise.all([client.from('gift_catalog').select('slug,name,base_price,active').order('sort_order'),client.from('bsc_models').select('slug,name,price').order('name'),client.from('standard_products').select('slug,name,price').order('name')])
        if(gift.error||bsc.error||standard.error)throw Error()
        next=[...standard.data.map(o=>({id:o.slug,slug:o.slug,label:o.name,detail:'Personalizirana štampa',price:o.price,source:'standard_products' as const})),...gift.data.map(o=>({id:'gift/'+o.slug,label:o.name,slug:o.slug,detail:'Promo artikli',price:o.base_price,active:o.active,source:'gift_catalog' as const})),
          ...bsc.data.map(o=>({id:'bsc/'+o.slug,label:o.name,slug:o.slug,detail:'BSC editor',price:o.price,source:'bsc_models' as const}))]
      }else if(tab==='coupons'){
        const {data,error}=await client.from('coupons').select('*').order('code').range(offset,end)
        if(error)throw error
        next=data.map(o=>({id:o.code,label:o.code,active:o.active,detail:o.percent+'% · Iskorišten '+o.uses+' puta'}))
      }else{
        const {data,error}=await client.from('shop_settings').select('*').eq('id',1).single()
        if(error)throw error
        if(active){setFee(String(data.delivery_fee));setPickup(data.pickup_address)}
      }
      if(active)setRows(next)
    }
    load().catch(()=>active&&setMessage('Podaci nisu učitani. Provjeri pristup i vezu.')).finally(()=>active&&setLoading(false))
    return ()=>{active=false}
  },[access,tab,revision,offset,db])
  useEffect(()=>{
    if(!db||access!=='staff'||!selected)return
    let active=true
    db.from('orders').select('payment_status,customer,pickup_address,payment_method,subtotal,shipping,discount,total,order_items(id,title,quantity,unit_price),order_events(status,changed_at)').eq('id',selected).single()
      .then(({data,error})=>{if(active){if(error)setMessage('Narudžba nije učitana.');else setDetail(data as Detail)}})
    return ()=>{active=false}
  },[db,selected,access,revision])
  async function change(action:()=>PromiseLike<{error:unknown}>){
    if(busy)return
    setBusy(true);setMessage('')
    try{if((await action()).error)throw Error();setRevision(v=>v+1);setMessage('Sačuvano.')}
    catch{setMessage('Promjena nije sačuvana. Osvježi podatke i pokušaj ponovo.')}
    finally{setBusy(false)}
  }
  async function download(id:string){
    const {data,error}=await db!.from('order_items').select('artwork').eq('id',id).single()
    if(error){setMessage('Datoteka nije dostupna.');return}
    try{
      const {downloadOrderArtwork}=await import('@/lib/download-order-artwork')
      await downloadOrderArtwork(id,data.artwork)
    }catch{setMessage('Preuzimanje dizajna nije uspjelo.')}
  }
  async function runJob(action:string,number?:string){
    setBusy(true)
    try {
      const r=await fetch('/api/admin/order-jobs',{method:'POST',headers:{'Content-Type':'application/json',...await shopHeaders()},body:JSON.stringify({action,number})})
      if(!r.ok)throw Error()
      setMessage((await r.json()).message);setRevision(v=>v+1)
    }catch{setMessage('Zahtjev nije uspio.')}finally{setBusy(false)}
  }
  function catalog(e:FormEvent<HTMLFormElement>,r:Row){
    e.preventDefault();const form=new FormData(e.currentTarget);const price=Number(form.get('price'))
    const fields=r.source!=='gift_catalog'?{price}:{base_price:price,active:form.has('active')}
    void change(()=>db!.from(r.source!).update(fields).eq('slug',r.slug).select('slug').single())
  }
  return <main className="content-page"><h1>Administracija.</h1>
    {access!=='staff'?<section className="panel">{access==='loading'?'Provjera pristupa…':access==='denied'?'Ovaj račun nema pristup administraciji.':<Link href="/account" className="text-link">Prijava na račun ↗</Link>}</section>:
    <><nav className="shop-tabs" aria-label="Administracija">{(Object.keys(tabs) as Tab[]).map(k=><button aria-pressed={tab===k} key={k} onClick={()=>{setTab(k);setSelected('');setRows([]);setDetail(null);setMessage('');setOffset(0)}}>{tabs[k]}</button>)}</nav>
    {message&&<p role="status">{message}</p>}
    <section className="panel formstack"><h2>{tabs[tab]}</h2>
    {tab==='settings'&&<button disabled={busy} className="text-link" onClick={()=>runJob('mail')}>Pošalji obavijesti na čekanju</button>}
    {loading?<p>Učitavanje…</p>:<>
    {tab==='settings'?<form className="formstack shop-form" onSubmit={e=>{e.preventDefault();void change(()=>db!.from('shop_settings').update({delivery_fee:Number(fee),pickup_address:pickup.trim()}).eq('id',1).select('id').single())}}>
      <label>Dostava (KM)<input type="number" step=".01" min="0" required value={fee} onChange={e=>setFee(e.target.value)}/></label>
      <label>Adresa preuzimanja (opcionalno)<input maxLength={250} value={pickup} onChange={e=>setPickup(e.target.value)}/></label><button disabled={busy} className="acid action">Sačuvaj postavke</button></form>:null}
    {tab==='coupons'&&<form className="shop-inline" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void change(()=>db!.from('coupons').insert({code:String(f.get('code')).trim().toUpperCase(),percent:Number(f.get('percent')),max_uses:f.get('limit')?Number(f.get('limit')):null}))}}>
      <label>Kod<input name="code" required maxLength={40}/></label><label>Popust (%)<input name="percent" type="number" min=".01" max="100" step=".01" required/></label><label>Broj korištenja<input name="limit" type="number" min="1"/></label><button className="acid action" disabled={busy}>Dodaj kupon</button></form>}
    {!rows.length&&tab!=='settings'&&<p>Nema zapisa.</p>}
    {rows.map(r=><article key={r.id} className="shop-record"><strong>{r.label}</strong><p>{r.detail}</p>
      {tab==='orders'&&<><button className="text-link" onClick={()=>{setDetail(null);setSelected(selected===r.id?'':r.id)}}>{orderStatuses[r.status!]} · Detalji</button>
      {selected===r.id&&detail&&<div className="formstack"><p>{Object.values(detail.customer).filter(Boolean).join(' · ')}</p>
      <p>{detail.pickup_address||'Dostava na adresu'} · {detail.payment_method==='cod'?'Pouzećem':detail.payment_method==='bankart_debit'?'Bankart · '+detail.payment_status:'Upit'}</p>
      {detail.payment_method==='bankart_debit'&&<button disabled={busy} onClick={()=>runJob('payment',r.label)}>Provjeri uplatu</button>}
      {detail.order_items.map(i=><p key={i.id}>{i.quantity} × {i.title} · {i.unit_price?money(i.unit_price):'Na upit'} <button className="text-link" onClick={()=>download(i.id)}>Preuzmi dizajn</button></p>)}
      <p>Dostava {money(detail.shipping)} · Popust {money(detail.discount)}</p>
      <label>Status<select disabled={busy} value={r.status} onChange={e=>{const status=e.target.value;void change(()=>db!.from('orders').update({status}).eq('id',r.id).eq('status',r.status).select('id').single())}}>{Object.entries(orderStatuses).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      <details><summary>Historija statusa</summary>{[...detail.order_events].sort((a,b)=>a.changed_at.localeCompare(b.changed_at)).map(e=><p key={e.changed_at}>{new Date(e.changed_at).toLocaleString('bs-BA')} · {orderStatuses[e.status]}</p>)}</details></div>}</>}
      {tab==='coupons'&&<button disabled={busy} className="text-link" onClick={()=>change(()=>db!.from('coupons').update({active:!r.active}).eq('code',r.id).select('code').single())}>{r.active?'Deaktiviraj':'Aktiviraj'}</button>}
      {tab==='catalog'&&<form className="shop-inline" onSubmit={e=>catalog(e,r)}><label>Cijena (KM)<input name="price" type="number" min="0" step=".01" required defaultValue={r.price}/></label>{r.source==='gift_catalog'&&<label><input type="checkbox" name="active" defaultChecked={r.active}/> Aktivan</label>}<button disabled={busy}>Sačuvaj</button></form>}
    </article>)}
    {tab!=='catalog'&&tab!=='settings'&&(offset>0||rows.length===30)&&<div className="shop-links"><button disabled={!offset} onClick={()=>{setSelected('');setOffset(offset-30)}}>Prethodna</button><button disabled={rows.length<30} onClick={()=>{setSelected('');setOffset(offset+30)}}>Sljedeća</button></div>}
    </>}</section></>}</main>
}

