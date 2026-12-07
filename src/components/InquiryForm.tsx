'use client'
import { useRef, useState } from 'react'
import { type CartItem } from '@/lib/cart'

export default function InquiryForm({items, onSent}:{items?:CartItem[],onSent?:(id:string)=>void}) {
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [receipt,setReceipt]=useState('')
  const requestId=useRef('')
  async function submit(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault()
    if(busy)return
    setBusy(true);setError('')
    const form=new FormData(event.currentTarget)
    try {
      requestId.current ||= crypto.randomUUID()
      const response=await fetch('/api/upiti',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({
        id:requestId.current,kind:items?'cart':'business',name:form.get('name'),email:form.get('email'),
        company:form.get('company')||'',message:form.get('message')||'',items:items||[]
      })})
      const data=await response.json()
      if(!response.ok)throw new Error(data.error||'Slanje nije uspjelo. Pokušaj ponovo.')
      setReceipt(data.id);onSent?.(data.id)
    }catch(e){setError(e instanceof Error?e.message:'Slanje nije uspjelo. Pokušaj ponovo.')}
    finally{setBusy(false)}
  }
  if(receipt)return <p className="panel result-text" role="status">Upit je zaprimljen. Broj upita: <strong>{receipt}</strong>.</p>
  return <form className="panel formstack" onSubmit={submit}>
    <h2>{items?'Zatraži ponudu':'Upit za firmu'}</h2>
    <label>Ime i prezime<input name="name" autoComplete="name" required maxLength={120}/></label>
    {!items && <label>Naziv firme<input name="company" autoComplete="organization" required maxLength={150}/></label>}
    <label>E-mail<input type="email" name="email" autoComplete="email" required maxLength={254}/></label>
    <label>{items?'Napomena (opcionalno)':'Proizvodi, količine i rok'}<textarea name="message" required={!items} maxLength={3000}/></label>
    {error && <p className="error-text" role="alert">{error}</p>}
    <button className="acid action justify-self-start" type="submit" disabled={busy}>{busy?'Šaljem…':'Pošalji upit ↗'}</button>
  </form>
}
