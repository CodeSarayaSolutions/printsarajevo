import Link from 'next/link'
import { categories } from '@/lib/products'

export default function Products() {
  return <main className="content-page"><h1>Odaberi proizvod.</h1>
    <div className="catalog-grid">{categories.map((c,i)=><Link className="catalog-tile" href={c.href} key={c.href}><img src={'/brand/product-'+i+'.webp'} alt=""/>{c.name} ↗</Link>)}</div>
  </main>
}
