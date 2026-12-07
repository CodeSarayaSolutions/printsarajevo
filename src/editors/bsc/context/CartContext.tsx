'use client'
import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { addCartItem, getCartItem, updateCartItem } from '@/lib/cart'
import type { CanvasElement } from '../components/2d/PosterCanvas'

export interface CartItemCustomization {
  elements?: CanvasElement[]
  paperSize?: string
  orientation?: "vertical" | "horizontal"
  text?: string
  textColor?: string
  textFont?: string
  image?: string
  imagePosition?: { x: number; y: number }
  imageScale?: number
  allImages?: string[] // All images used in the design (1-4)
  designCode?: string // Design code for reference
  graphics?: Record<string, unknown> // Full graphics data with positions
  texts?: Record<string, unknown> // Text data with styling
  previewImages?: Array<{ name: string; url: string }>
  printZones?: Array<{ name: string; url: string; widthCm: number; heightCm: number }>
  previewImage?: string
  productType?: 'poster' | 'wallpaper' | '3d'
  wallpaperWidth?: number
  wallpaperHeight?: number
  wallpaperMode?: 'mural' | 'repeat'
  /** Normalized mural pan (0–1) + zoom (1–2); persisted for print export. */
  wallpaperPanU?: number
  wallpaperPanV?: number
  wallpaperZoom?: number
  imageWidth?: number
  imageHeight?: number
  modelPath?: string
}

export interface CartItem {
  id: string // Unique cart item ID
  productId: string
  productName: string
  productImage: string
  productSlug: string
  variant?: {
    name: string
    value: string
  }
  color?: string
  size?: string
  quantity: number
  unitPrice: number
  salePrice?: number
  customization?: CartItemCustomization
  isPersonalized: boolean
  modelPath?: string
  addedAt: number
}


type Input = Omit<CartItem,'id'|'addedAt'>

function cartInput(item: Input) {
  const print = item.customization?.productType
  const editor = print === '3d' ? 'bsc' : 'print'
  const editHref = editor === 'bsc'
    ? '/studio/bsc?model=' + encodeURIComponent(item.modelPath || '/bsc/shirt/scene.gltf')
    : '/studio/print?product=' + (print || 'poster')
  return {title:item.productName, quantity:item.quantity, unitPrice:item.unitPrice,
    preview:item.customization?.previewImage || item.productImage, design:item, editor, editHref}
}

export function useCart() {
  const id = useSearchParams().get('cartId')
  const [current,setCurrent] = useState<(Input & { id:string }) | null>(null)
  useEffect(() => {
    let active = true
    if(id) void getCartItem(id).then(row => {
      if(active && row && (row.editor === 'bsc' || row.editor === 'print')) setCurrent({...row.design as Input, quantity:row.quantity, id})
    })
    return () => { active = false }
  },[id])
  const getItemById = useCallback((key:string) => current?.id === key ? current : undefined,[current])
  const addItem = useCallback(async (item:Input,_options?:{openCart?:boolean}) => {
    if(id) await updateCartItem(id,cartInput({...item, quantity:current?.quantity ?? item.quantity}))
    else await addCartItem(cartInput(item))
  },[id,current])
  const updateItemDesign = useCallback(async (key:string,color:string,customization:CartItemCustomization,size?:string) => {
    if(!current || key !== current.id) throw new Error('Proizvod nije pronađen.')
    await updateCartItem(key,cartInput({...current,color,size,customization}))
  },[current])
  return { addItem, getItemById, updateItemDesign }
}
