import { notFound } from 'next/navigation'
import { giftCatalog } from '@/editors/gift/catalog'
import PosterEditor from '@/editors/gift/PosterEditor'

export default async function Page() {
  const product = (await giftCatalog()).find(p => p.slug === 'poster')
  if (!product) notFound()
  return <PosterEditor product={product} />
}
