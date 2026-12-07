import { notFound, redirect } from 'next/navigation'
import { giftCatalog } from '@/editors/gift/catalog'
import GiftEditor from '@/editors/gift/GiftEditor'

export default async function Page({params}: {params: Promise<{slug: string}>}) {
  const {slug} = await params
  if (slug === 'poster') redirect('/studio/poster')
  const product = (await giftCatalog()).find(p => p.slug === slug)
  if (!product || !product.model_path) notFound()
  return <GiftEditor product={product} />
}
