'use client'
import {useEffect,useState} from 'react'
import Link from 'next/link'
const labels:Record<string,string>={paid:'Plaćanje je potvrđeno.',failed:'Plaćanje nije uspjelo.',pending:'Čekamo potvrdu banke.',refunded:'Iznos je refundiran.',partially_refunded:'Dio iznosa je refundiran.'}
export default function PaymentResult(){
  const [status,setStatus]=useState('pending'),[number,setNumber]=useState('')
  useEffect(()=>{
    const id=new URLSearchParams(location.search).get('o')||''
    setNumber(id)
    let active=true,timer:ReturnType<typeof setTimeout>
    async function check(){
      try{const r=await fetch('/api/payments/bankart/status?o='+encodeURIComponent(id),{cache:'no-store'})
        if(!active)return
        if(!r.ok){setStatus('unknown');return}
        const data=await r.json()
        if(!active)return
        setStatus(data.status)
        if(data.status!=='pending')return
      }catch{if(!active)return}
      timer=setTimeout(check,5000)
    }
    if(id)void check();else setStatus('unknown')
    return ()=>{active=false;clearTimeout(timer)}
  },[])
  return <main className="content-page"><h1>Plaćanje.</h1><section className="panel formstack"><h2>{labels[status]||'Status nije dostupan.'}</h2><p>{number}</p><Link className="text-link" href="/account">Moj račun ↗</Link></section></main>
}

