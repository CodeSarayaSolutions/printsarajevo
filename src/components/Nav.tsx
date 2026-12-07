'use client'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { ArrowUpRight, ShoppingBag, UserRound } from 'lucide-react'
import { countCartItems } from '@/lib/cart'
import EditorNav from './EditorNav'

export default function Nav() {
  const path = usePathname()
  const [count, setCount] = useState(0)
  useEffect(() => {
    const refresh = () => { countCartItems().then(setCount).catch(() => {}) }
    refresh()
    window.addEventListener('cartchange', refresh)
    window.addEventListener('focus', refresh)
    return () => {window.removeEventListener('cartchange', refresh);window.removeEventListener('focus',refresh)}
  }, [path])
  const home = path === '/'
  if (path.startsWith('/dizajniraj/') || (path.startsWith('/studio/') && path !== '/studio/gift')) {
    return <EditorNav path={path} />
  }
  return <header className={home ? 'brandnav home-nav' : 'brandnav inner-nav'}>
    <Link href="/" className="brand" aria-label="Print Sarajevo — početna"><img src="/brand/wordmark.webp" alt="printsarajevo"/></Link>
    <nav aria-label="Glavna navigacija" className="navpill">
      <Link className={path !== '/za-firme' ? 'current' : ''} href={home ? '#proizvodi' : '/proizvodi'}>Proizvodi</Link>
      <Link className={path === '/za-firme' ? 'current' : ''} href="/za-firme">Za firme</Link>
    </nav>
    <div className="nav-end"><Link href="/account" className="cartlink" aria-label="Moj račun"><UserRound size={20}/></Link>{(count>0 || !home) && <Link className="cartlink" href="/korpa" aria-label={'Korpa, artikala: '+count}><ShoppingBag size={21}/>{count || ''}</Link>}
      <Link className="acid navcta" href="/proizvodi">Odaberi proizvod <ArrowUpRight/></Link>
    </div>
  </header>
}

