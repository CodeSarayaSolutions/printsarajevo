'use client'
import { useState,useEffect,useCallback } from 'react'
import Link from 'next/link'

import { listCartItems,removeCartItem,updateCartItem,type CartItem } from '@/lib/cart'

export default function Cart() {
  const [items,setItems]=useState<CartItem[]|null>(null)
  const [error,setError]=useState('')
  const load=useCallback(()=>{listCartItems().then(setItems).catch(()=>setError('Korpa se nije mogla otvoriti u ovom pregledniku.'))},[])
  useEffect(()=>{load();window.addEventListener('cartchange',load);return ()=>window.removeEventListener('cartchange',load)},[load])
  const format=(price:number)=>new Intl.NumberFormat('bs-BA',{style:'currency',currency:'BAM'}).format(price)
  return <main className="content-page"><h1>Tvoja korpa.</h1>
    {error&&<p className="error-text" role="alert">{error}</p>}
    {!items ? <p>Učitavanje…</p> : !items.length ? <section className="panel"><h2>Korpa je prazna.</h2><p className="my-4">Odaberi proizvod i dodaj svoj dizajn.</p><Link className="acid action" href="/proizvodi">Odaberi proizvod ↗</Link></section>
    : <div className="split"><section aria-label="Artikli">{items.map(item=><article className="cartrow" key={item.id}>
        {item.preview && <img src={item.preview} alt={'Pregled: '+item.title}/>}
        <div><h2>{item.title}</h2><p><button aria-label={'Smanji količinu: '+item.title} disabled={item.quantity<=1} onClick={()=>updateCartItem(item.id,{...item,quantity:item.quantity-1}).catch(()=>setError('Količina nije promijenjena.'))}>−</button> {item.quantity} kom. <button aria-label={'Povećaj količinu: '+item.title} disabled={item.quantity>=999} onClick={()=>updateCartItem(item.id,{...item,quantity:item.quantity+1}).catch(()=>setError('Količina nije promijenjena.'))}>+</button> · {item.unitPrice>0?format(item.quantity*item.unitPrice):'Cijena na upit'}</p>
        <div className="cart-actions">{item.editHref&&<Link className="text-link" href={item.editHref+(item.editHref.includes('?')?'&':'?')+'cartId='+encodeURIComponent(item.id)}>Uredi dizajn</Link>}
        <button type="button" onClick={()=>removeCartItem(item.id).catch(()=>setError('Uklanjanje nije uspjelo.'))}>Ukloni</button></div></div>
      </article>)}</section><section className="panel formstack"><h2>Sažetak</h2><p>{items.some(i=>!i.unitPrice)?'Korpa sadrži artikle na upit.':format(items.reduce((n,i)=>n+i.unitPrice*i.quantity,0))}</p><Link href="/checkout" className="acid action">Nastavi na dostavu ↗</Link></section></div>}
  </main>
}
