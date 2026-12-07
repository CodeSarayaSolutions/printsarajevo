'use client'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import gsap from 'gsap'
import { categories } from '@/lib/products'
import RecolouredShirt from '@/components/RecolouredShirt'

const colours = [
  {label:'Ljubičasta',hex:'#7c21d4'},
  {label:'Krem',hex:'#f3e5d5'},
  {label:'Crna',hex:'#101014'}
] as const
export default function Home() {
  const ref = useRef<HTMLElement>(null)
  const [colour, setColour] = useState(0)
  const selectedColour = colours[colour].label
  useEffect(() => {
    const media = gsap.matchMedia()
    media.add('(prefers-reduced-motion: no-preference)', () => {
      const ctx = gsap.context(() => { gsap.from('.intro > *, .product-label', {y:10,opacity:0,stagger:0.045,duration:0.48,ease:'power2.out',clearProps:'all'}) },ref)
      return () => ctx.revert()
    })
    return () => media.revert()
  },[])
  return <main ref={ref} className="landing">
    {selectedColour === 'Ljubičasta'
      ? <img className="hero-textile" src="/brand/shirt.webp" alt="Ljubičasta majica s limeta zelenim spiralnim printom" />
      : <RecolouredShirt colour={selectedColour} />}
    <section className="intro">
      <h1>Tvoja ideja.<br/><em>Tvoj dizajn.</em></h1>
      <p>Odaberi proizvod i kreiraj<br/> svoj dizajn u editoru.</p>
      <Link className="acid designcta" href={categories[0].href}>Dizajniraj majicu <ArrowRight strokeWidth={2.4}/></Link>
    </section>
    <div className="swatches" role="group" aria-label="Boja majice u pregledu">{colours.map((c,i)=><button key={c.label} type="button" onClick={()=>setColour(i)} aria-label={c.label} title={c.label} aria-pressed={i===colour} style={{background:c.hex}}/>)}</div>
    <section id="proizvodi" aria-labelledby="pick-title" className="home-products">
      <h2 id="pick-title">Šta želiš dizajnirati?</h2>
      <div className="product-tray">{categories.map((c,i)=><Link key={c.name} href={c.href} className="product-link">
        <img src={'/brand/product-'+i+'.webp'} alt=""/>
        <span className="product-label">{c.name}<span className="circle-arrow"><ArrowRight/></span></span>
      </Link>)}</div>
    </section>
  </main>
}

