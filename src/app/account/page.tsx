'use client'
import Link from 'next/link'
import { useEffect, useState, type FormEvent } from 'react'
import type { User } from '@supabase/supabase-js'
import { shopClient, money, orderStatuses } from '@/lib/shop-client'
import { countCartItems } from '@/lib/cart'

type Profile = {full_name:string;phone:string;address:string;city:string;postal_code:string}
type Order = {id:string;order_number:string;status:string;created_at:string;total:number|null;order_items:{title:string;quantity:number}[]}
type Design = {href:string;title:string}
const blank:Profile={full_name:'',phone:'',address:'',city:'',postal_code:''}
const profileLabels:Record<keyof Profile,string>={full_name:'Ime i prezime',phone:'Telefon',address:'Adresa',city:'Grad',postal_code:'Poštanski broj'}

export default function Account(){
  const db=shopClient()
  const [user,setUser]=useState<User|null>(null)
  const [ready,setReady]=useState(false)
  const [mode,setMode]=useState<'login'|'register'|'forgot'|'reset'>('login')
  const [profile,setProfile]=useState<Profile>(blank)
  const [orders,setOrders]=useState<Order[]>([])
  const [designs,setDesigns]=useState<Design[]>([])
  const [staff,setStaff]=useState(false)
  const [message,setMessage]=useState('')
  const [busy,setBusy]=useState(false)
  useEffect(()=>{
    if(!db){setReady(true);return}
    if(new URLSearchParams(location.search).get('mode')==='recovery')setMode('reset')
    const {data}=db.auth.onAuthStateChange((event,session)=>{
      setUser(session?.user??null);setReady(true)
      if(event==='PASSWORD_RECOVERY')setMode('reset')
    })
    return ()=>data.subscription.unsubscribe()
  },[db])
  const uid=user?.id
  useEffect(()=>{
    if(!db||!uid)return
    let current=true
    async function load(){
      const client=db!
      const membership=await client.from('profiles').upsert({user_id:uid,full_name:user?.user_metadata.full_name||''},{onConflict:'user_id',ignoreDuplicates:true})
      if(membership.error)throw Error()
      const [a,b,c,d]=await Promise.all([
        client.from('profiles').select('full_name,phone,address,city,postal_code').eq('user_id',uid).single(),
        client.from('orders').select('id,order_number,status,total,created_at,order_items(title,quantity)').eq('user_id',uid).order('created_at',{ascending:false}),
        client.from('saved_designs').select('href,title').eq('user_id',uid).order('updated_at',{ascending:false}),
        client.rpc('is_staff'),
      ])
      if(!current)return
      if(a.error||b.error||c.error||d.error)throw Error()
      setProfile(a.data);setOrders(b.data as Order[]);setDesigns(c.data);setStaff(d.data===true)
      await countCartItems()
      if(current)window.dispatchEvent(new Event('cartchange'))
    }
    load().catch(()=>current&&setMessage('Podaci računa nisu učitani. Osvježi stranicu za novi pokušaj.'))
    return ()=>{current=false}
  },[uid,db]) // A token refresh keeps the same membership.
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(!db||busy)return
    const f=new FormData(e.currentTarget),email=String(f.get('email')||''),password=String(f.get('password')||'')
    setBusy(true);setMessage('')
    try {
      if(mode==='reset'){
        const {error}=await db.auth.updateUser({password})
        if(error)throw error
        history.replaceState(null,'','/account');setMode('login');setMessage('Nova lozinka je sačuvana.')
      } else if(user){
        const {error}=await db.from('profiles').upsert({...profile,user_id:user.id})
        if(error)throw error
        setMessage('Kontakt i adresa su sačuvani.')
      } else if(mode==='register'){
        const {error}=await db.auth.signUp({email,password,options:{emailRedirectTo:location.origin+'/account',data:{full_name:String(f.get('name')||'')}}})
        if(error)throw error
        setMessage('Provjeri e-mail za potvrdu računa.');setMode('login')
      } else if(mode==='forgot'){
        const {error}=await db.auth.resetPasswordForEmail(email,{redirectTo:location.origin+'/account?mode=recovery'})
        if(error)throw error
        setMessage('Ako postoji račun, na e-mail stiže poveznica za novu lozinku.')
      } else {
        const {error}=await db.auth.signInWithPassword({email,password})
        if(error)throw error
      }
    }catch(err){setMessage(err instanceof Error?err.message:'Zahtjev nije uspio.')}
    finally{setBusy(false)}
  }
  async function logout(){
    const result=await db!.auth.signOut({scope:'local'})
    if(result.error){setMessage('Odjava nije uspjela.');return}
    setProfile(blank);setOrders([]);setDesigns([]);setStaff(false);setMessage('');setMode('login')
    window.dispatchEvent(new Event('cartchange'))
  }
  return <main className="content-page"><h1>Moj račun.</h1>
  {message&&<p className="panel" role="status">{message}</p>}
  {!db?<section className="panel">Prijava će biti dostupna nakon povezivanja prodavnice.</section>:!ready?<p>Učitavanje…</p>:
  !user||mode==='reset'?<form className="panel formstack shop-form" onSubmit={submit}>
    <h2>{{login:'Prijava',register:'Napravi račun',forgot:'Obnova lozinke',reset:'Nova lozinka'}[mode]}</h2>
    {mode==='register'&&<label>Ime i prezime<input name="name" autoComplete="name" required maxLength={120}/></label>}
    {mode!=='reset'&&<label>E-mail<input type="email" name="email" autoComplete="email" required/></label>}
    {mode!=='forgot'&&<label>Lozinka<input type="password" name="password" minLength={mode==='login'?1:8} autoComplete={mode==='login'?'current-password':'new-password'} required/></label>}
    <button disabled={busy} className="acid action">{{login:'Prijavi se',register:'Registruj se',forgot:'Pošalji poveznicu',reset:'Sačuvaj lozinku'}[mode]}</button>
    <div className="shop-links">{mode!=='login'&&<button type="button" onClick={()=>setMode('login')}>Prijava</button>}
    {mode==='login'&&<><button type="button" onClick={()=>setMode('register')}>Napravi račun</button><button type="button" onClick={()=>setMode('forgot')}>Zaboravljena lozinka?</button></>}</div>
  </form>:<><div className="shop-links">{staff&&<Link href="/admin">Administracija ↗</Link>}<button onClick={logout}>Odjava</button></div>
    <div className="split"><section className="panel formstack"><h2>Moje narudžbe</h2>{!orders.length&&<p>Još nema narudžbi.</p>}
    {orders.map(o=><details key={o.id}><summary>{o.order_number} · {orderStatuses[o.status]} · {o.total===null?'Na upit':money(o.total)}</summary>
      <p>{new Date(o.created_at).toLocaleDateString('bs-BA')}</p>{o.order_items.map((i,k)=><p key={k}>{i.quantity} × {i.title}</p>)}</details>)}
    <h2>Moji dizajni</h2>{!designs.length&&<p>Sačuvani dizajni će se pojaviti ovdje.</p>}
    {designs.filter(d=>/^\/(studio\/|dizajniraj\/)/.test(d.href)).map(d=><Link key={d.href} href={d.href} className="text-link">{d.title} ↗</Link>)}</section>
    <form className="panel formstack" onSubmit={submit}><h2>Podaci za dostavu</h2><p>{user.email}</p>
      {(Object.keys(blank) as (keyof Profile)[]).map(k=><label key={k}>{profileLabels[k]}<input value={profile[k]} maxLength={180} onChange={e=>setProfile({...profile,[k]:e.target.value})}/></label>)}
      <button className="acid action" disabled={busy}>Sačuvaj podatke</button><button type="button" onClick={()=>setMode('reset')}>Promijeni lozinku</button>
    </form></div></>}</main>
}

