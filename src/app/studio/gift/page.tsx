import { isProductListed } from '@/lib/product-visibility'
import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'
import { giftCatalog } from '@/editors/gift/catalog'
import '@/editors/gift/gift.css'

const images: Record<string, string> = {
  cup: '/brand/product-1.webp', shirt: '/brand/product-0.webp',
}

const cardOrder = ['shirt', 'hoodie', 'cup', 'cap', 'bag', 'badge', 'lighter']
const rank = new Map(cardOrder.map((slug, index) => [slug, index]))

export default async function Page() {
  const products = (await giftCatalog())
    .filter(product => product.slug !== 'poster' && isProductListed(product.slug))
    .sort((a, b) => (rank.get(a.slug) ?? rank.size) - (rank.get(b.slug) ?? rank.size))
  return <main className="gift-picker">
    <h1>Promo <em>artikli.</em></h1>
    <div className="gift-cards">
      {products.map(product => {
        const image = images[product.slug] || `/gift/catalog/${product.slug}.webp`
        return <Link href={`/studio/gift/${product.slug}`} key={product.slug}>
          <img src={image} alt="" width={560} height={310} loading="lazy" />
          <span>{product.name}<ArrowUpRight size={18} aria-hidden /></span>
        </Link>
      })}
    </div>
  </main>
}
