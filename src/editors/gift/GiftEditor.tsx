'use client'

import { useEditorExit } from '@/lib/editor-exit'
import React, { Suspense, useState, useRef, useCallback, useEffect, useMemo } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Image as ImageIcon, Palette, ShoppingCart, Trash2, Check,
  Plus, Minus, Save, Copy, Download, Type, Bold, Italic, X,
} from 'lucide-react'
import { Button } from '@/editors/gift/Button'
import type { GiftProduct } from './catalog'
import { addCartItem, getCartItem, updateCartItem } from '@/lib/cart'
import { cloudDrafts, draftLink, readDraft, saveDraft, readImage } from './draft'
import './gift.css'
import toast from 'react-hot-toast'
const EditorModelViewer = dynamic(() => import('@/editors/gift/EditorModelViewer'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full flex items-center justify-center bg-gray-900">
      <div className="animate-pulse text-4xl">🎨</div>
    </div>
  ),
})


const AREA_ROTATIONS: Record<'front' | 'brim' | 'back' | 'leftSleeve' | 'rightSleeve', { x: number; y: number }> = {
  front: { x: 0, y: 0 },
  brim: { x: 1, y: 0 },
  back: { x: 0, y: Math.PI },
  leftSleeve: { x: 0, y: Math.PI / 2 },
  rightSleeve: { x: 0, y: -Math.PI / 2 },
}

const editorColors = [
  { name: 'Bijela', value: '#ffffff' },
  { name: 'Crna', value: '#1a1a1a' },
  { name: 'Crvena', value: '#ef4444' },
  { name: 'Plava', value: '#3b82f6' },
  { name: 'Zelena', value: '#10b981' },
  { name: 'Žuta', value: '#f59e0b' },
]

interface GraphicItem {
  id: string
  /** Local data URL for instant preview on canvas / 3D (avoids storage CORS). */
  src: string
  position: { x: number; y: number }
  scale: number
  rotation: number
  area: 'front' | 'brim' | 'back' | 'rightSleeve' | 'leftSleeve'
}

interface TextItem {
  id: string
  content: string
  position: { x: number; y: number }
  fontSize: number
  fontFamily: string
  fontWeight: 'normal' | 'bold'
  fontStyle: 'normal' | 'italic'
  color: string
  area: 'front' | 'brim' | 'back'
}

const textColors = [
  { name: 'Crna', value: '#000000' },
  { name: 'Bijela', value: '#ffffff' },
  { name: 'Crvena', value: '#ef4444' },
  { name: 'Plava', value: '#3b82f6' },
  { name: 'Zelena', value: '#10b981' },
  { name: 'Žuta', value: '#f59e0b' },
  { name: 'Ljubičasta', value: '#8b5cf6' },
  { name: 'Roza', value: '#ec4899' },
]

const fontFamilies = [
  { name: 'Arial', value: 'Arial' },
  { name: 'Times New Roman', value: 'Times New Roman' },
  { name: 'Georgia', value: 'Georgia' },
  { name: 'Verdana', value: 'Verdana' },
  { name: 'Courier New', value: 'Courier New' },
  { name: 'Cursive', value: 'cursive' },
  { name: 'Brush Script', value: 'Brush Script MT, cursive' },
  { name: 'Comic Sans', value: 'Comic Sans MS, cursive' },
]

const modelPrintAreas: Record<string, { id: string; name: string; icon: string }[]> = {
  'shirt': [
    { id: 'front', name: 'Prednja', icon: '👕' },
    { id: 'back', name: 'Zadnja', icon: '🔙' },
    { id: 'leftSleeve', name: 'L rukav', icon: '💪' },
    { id: 'rightSleeve', name: 'D rukav', icon: '💪' },
  ],
  'badge': [{ id: 'front', name: 'Prednja', icon: '🔘' }],
  'cup': [{ id: 'front', name: 'Prednja', icon: '☕' }],
  'lighter': [{ id: 'front', name: 'Prednja', icon: '🔥' }],
  'cap': [{ id: 'front', name: 'Prednja', icon: '🧢' }, { id: 'brim', name: 'Šilt', icon: '🧢' }],
  'pen': [{ id: 'front', name: 'Prednja', icon: '✏️' }],
  'bag': [
    { id: 'front', name: 'Prednja', icon: '👜' },
    { id: 'back', name: 'Zadnja', icon: '🔙' },
  ],
  'hoodie': [
    { id: 'front', name: 'Prednja', icon: '🧥' },
    { id: 'back', name: 'Zadnja', icon: '🔙' },
    { id: 'leftSleeve', name: 'L rukav', icon: '💪' },
    { id: 'rightSleeve', name: 'D rukav', icon: '💪' },
  ],
  'default': [{ id: 'front', name: 'Prednja', icon: '📍' }],
}

function EditorPageInner({ product }: { product: GiftProduct }) {
  const searchParams = useSearchParams()
  const router = useRouter()
  const catalogModelPath = product.model_path!
  const currentProductName = product.name
  const printAreas = modelPrintAreas[product.slug] || modelPrintAreas.default

  const [graphics, setGraphics] = useState<Partial<Record<'front' | 'brim' | 'back' | 'rightSleeve' | 'leftSleeve', GraphicItem>>>({})
  const [texts, setTexts] = useState<Partial<Record<'front' | 'brim' | 'back', TextItem>>>({})
  const [productColor, setProductColor] = useState('#ffffff')
  const [showColorPicker, setShowColorPicker] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [selectedArea, setSelectedArea] = useState<'front' | 'brim' | 'back' | 'rightSleeve' | 'leftSleeve'>('front')
  const [showDeleteMenu, setShowDeleteMenu] = useState(false)
  const [showTextEditor, setShowTextEditor] = useState(false)
  const [editingText, setEditingText] = useState<TextItem | null>(null)
  const [showTextColorPicker, setShowTextColorPicker] = useState(false)
  const [keyboardHeight, setKeyboardHeight] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(typeof window !== 'undefined' ? window.innerHeight : 800)
  const [positioningMode, setPositioningMode] = useState<'image' | 'text'>('image')
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [designCode, setDesignCode] = useState<string | null>(null)
  const [showCodeModal, setShowCodeModal] = useState(false)

  const areaSupportsText = selectedArea === 'brim' || selectedArea === 'front' || selectedArea === 'back'
  const currentText = areaSupportsText ? texts[selectedArea as 'front' | 'brim' | 'back'] : null
  const currentGraphic = graphics[selectedArea] || null

  const mugGraphic = product.slug === 'cup' ? graphics.front : undefined
  // The mug UV print center sits slightly off the model's side axis.
  const targetRotation = mugGraphic
    ? { x: 0, y: Math.PI / 2 - 0.15, key: mugGraphic.id }
    : AREA_ROTATIONS[selectedArea]

  const viewerDecals = useMemo(
    () =>
      Object.values(graphics)
        .filter(Boolean)
        .map((graphic) => ({
          texture: graphic!.src,
          position: graphic!.position,
          scale: graphic!.scale,
          rotation: graphic!.rotation,
          area: graphic!.area,
        })),
    [graphics],
  )

  const viewerTexts = useMemo(
    () =>
      Object.values(texts)
        .filter(Boolean)
        .map((text) => ({
          id: text!.id,
          content: text!.content,
          position: text!.position,
          fontSize: text!.fontSize,
          fontFamily: text!.fontFamily,
          fontWeight: text!.fontWeight,
          fontStyle: text!.fontStyle,
          color: text!.color,
          area: text!.area,
        })),
    [texts],
  )

  const previewRef = useRef<HTMLDivElement>(null)
  const [quantity, setQuantity] = useState(1)
  const cartId = searchParams.get('cartId')
  const gridRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Keyboard handling for text editor
  useEffect(() => {
    if (!showTextEditor) { setKeyboardHeight(0); return }
    const vv = window.visualViewport
    if (!vv) { setViewportHeight(window.innerHeight); return }
    const onResize = () => {
      const kbH = window.innerHeight - vv.height
      setKeyboardHeight(kbH > 50 ? kbH : 0)
      setViewportHeight(vv.height)
    }
    vv.addEventListener('resize', onResize)
    vv.addEventListener('scroll', onResize)
    onResize()
    return () => { vv.removeEventListener('resize', onResize); vv.removeEventListener('scroll', onResize) }
  }, [showTextEditor])

  // Lock body scroll on iOS when text editor is open
  useEffect(() => {
    if (!showTextEditor) return
    const origOverflow = document.body.style.overflow
    const scrollY = window.scrollY
    document.body.style.overflow = 'hidden'
    document.body.style.position = 'fixed'
    document.body.style.top = `-${scrollY}px`
    document.body.style.width = '100%'
    return () => {
      document.body.style.overflow = origOverflow
      document.body.style.position = ''
      document.body.style.top = ''
      document.body.style.width = ''
      window.scrollTo(0, scrollY)
    }
  }, [showTextEditor])

  const loadDesignCode = searchParams.get('code')

  useEffect(() => {
    if (!loadDesignCode && !cartId) return
    let active = true
    type Saved = { product: string; graphics: typeof graphics; texts: typeof texts; color: string; selectedArea: typeof selectedArea }
    const lookup = loadDesignCode
      ? readDraft<Saved>(product.slug, loadDesignCode)
      : getCartItem(cartId!).then(row => {
          if (row?.editor !== 'gift') return undefined
          const value = row.design as Saved
          if (value.product !== product.slug) return undefined
          if (active) setQuantity(row.quantity)
          return value
        })
    lookup
      .then(draft => {
        if (!active) return
        if (!draft) { toast.error('Dizajn nije pronađen.'); return }
        acceptLoadedDesign();
        setGraphics(draft.graphics)
        setTexts(draft.texts)
        setProductColor(draft.color)
        setSelectedArea(draft.selectedArea)
        setDesignCode(loadDesignCode)
      })
      .catch(() => { if (active) toast.error('Greška pri učitavanju dizajna.') })
    return () => { active = false }
  }, [loadDesignCode, product.slug, cartId])

  const handleImageUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    event.target.value = ''
    if (!file.type.startsWith('image/')) { toast.error('Odaberite sliku.'); return }
    setUploading(true)
    try {
      const src = await readImage(file)
      setGraphics(prev => ({ ...prev, [selectedArea]: {
        id: crypto.randomUUID(), src, position: { x: 50, y: 50 }, scale: 1, rotation: 0, area: selectedArea,
      }}))
      setPositioningMode('image')
    } catch { toast.error('Slika nije učitana.') }
    finally { setUploading(false) }
  }

  const handleAreaChange = (area: 'front' | 'brim' | 'back' | 'rightSleeve' | 'leftSleeve') => setSelectedArea(area)

  // Grid drag
  const handleGridMouseDown = (e: React.MouseEvent | React.TouchEvent) => {
    if (positioningMode === 'image' && !currentGraphic) return
    if (positioningMode === 'text' && !currentText) return
    setIsDragging(true)
    updatePositionFromEvent(e)
  }
  const handleGridMouseMove = (e: React.MouseEvent | React.TouchEvent) => {
    if (!isDragging) return
    updatePositionFromEvent(e)
  }
  const handleGridMouseUp = () => setIsDragging(false)

  const updatePositionFromEvent = (e: React.MouseEvent | React.TouchEvent) => {
    if (!gridRef.current) return
    const rect = gridRef.current.getBoundingClientRect()
    let clientX: number, clientY: number
    if ('touches' in e) { clientX = e.touches[0].clientX; clientY = e.touches[0].clientY }
    else { clientX = e.clientX; clientY = e.clientY }
    const x = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100))
    const y = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100))
    if (positioningMode === 'image' && currentGraphic) {
      setGraphics(prev => ({ ...prev, [selectedArea]: { ...prev[selectedArea]!, position: { x, y } } }))
    } else if (positioningMode === 'text' && currentText) {
      setTexts(prev => ({ ...prev, [selectedArea as 'front' | 'brim' | 'back']: { ...prev[selectedArea as 'front' | 'brim' | 'back']!, position: { x, y } } }))
    }
  }

  const increaseScale = () => {
    if (positioningMode === 'image') {
      if (!currentGraphic) return
      setGraphics(prev => ({ ...prev, [selectedArea]: { ...prev[selectedArea]!, scale: Math.min(7, prev[selectedArea]!.scale + 0.1) } }))
    } else {
      if (!currentText) return
      updateText({ fontSize: Math.min(72, currentText.fontSize + 2) })
    }
  }
  const decreaseScale = () => {
    if (positioningMode === 'image') {
      if (!currentGraphic) return
      setGraphics(prev => ({ ...prev, [selectedArea]: { ...prev[selectedArea]!, scale: Math.max(0.2, prev[selectedArea]!.scale - 0.1) } }))
    } else {
      if (!currentText) return
      updateText({ fontSize: Math.max(8, currentText.fontSize - 2) })
    }
  }

  const handleDeleteClick = () => {
    const hasGraphic = !!currentGraphic
    const hasText = !!currentText
    if (hasGraphic && hasText) setShowDeleteMenu(true)
    else if (hasGraphic) deleteGraphic()
    else if (hasText) deleteText()
  }

  const deleteGraphic = () => {
    setGraphics(prev => { const n = { ...prev }; delete n[selectedArea]; return n })
    setShowDeleteMenu(false)
    if (currentText) setPositioningMode('text')
    toast.success('Slika obrisana')
  }

  const deleteText = () => {
    if (!areaSupportsText) return
    setTexts(prev => { const n = { ...prev }; delete n[selectedArea as 'front' | 'brim' | 'back']; return n })
    setShowDeleteMenu(false)
    if (currentGraphic) setPositioningMode('image')
    toast.success('Tekst obrisan')
  }

  const addText = () => {
    if (!areaSupportsText) return
    const isBlack = productColor.toLowerCase() === '#000000' || productColor.toLowerCase() === '#1a1a1a'
    const newText: TextItem = {
      id: Date.now().toString(), content: '', position: { x: 50, y: 50 },
      fontSize: 24, fontFamily: 'Arial', fontWeight: 'normal', fontStyle: 'normal',
      color: isBlack ? '#ffffff' : '#000000', area: selectedArea as 'front' | 'brim' | 'back',
    }
    setTexts(prev => ({ ...prev, [selectedArea]: newText }))
    setEditingText(newText)
    setShowTextEditor(true)
    setPositioningMode('text')
  }

  const updateText = (updates: Partial<TextItem>) => {
    if (!areaSupportsText || !currentText) return
    const updatedText = { ...currentText, ...updates }
    setTexts(prev => ({ ...prev, [selectedArea]: updatedText }))
    setEditingText(updatedText)
  }


  const { acceptLoadedDesign, acceptSavedDesign } = useEditorExit([graphics, texts, productColor, quantity]);
  const designData = { product: product.slug, graphics, texts, color: productColor, modelPath: catalogModelPath, selectedArea }

  const goToCheckout = async () => {
    setSaving(true)
    try {
      const source = previewRef.current?.querySelector('canvas')
      let preview = Object.values(graphics).find(Boolean)?.src
      if (source?.width && source.height) {
        const thumb = document.createElement('canvas')
        thumb.width = 400
        thumb.height = Math.round(400 * source.height / source.width)
        const context = thumb.getContext('2d')
        if (context) {
          context.fillStyle = '#211b29'
          context.fillRect(0, 0, thumb.width, thumb.height)
          context.drawImage(source, 0, 0, thumb.width, thumb.height)
          preview = thumb.toDataURL('image/jpeg', 0.85)
        }
      }
      const item = {
        title: currentProductName, editor: 'gift', quantity, unitPrice: product.base_price,
        design: designData, preview, editHref: '/studio/gift/' + product.slug,
      }
      if (cartId) await updateCartItem(cartId, item)
      else await addCartItem(item)
      router.push('/korpa')
    } catch { toast.error('Greška pri dodavanju u korpu.') }
    finally { setSaving(false) }
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      setDesignCode(await saveDraft(product.slug, designData, designCode))
      acceptSavedDesign();
      setShowCodeModal(true)
    } catch { toast.error('Dizajn se nije mogao sačuvati. Pokušajte ponovo.') }
    finally { setSaving(false) }
  }

  const copyCodeToClipboard = async () => {
    if (!designCode) return
    try { await navigator.clipboard.writeText(draftLink(designCode)); toast.success('Link kopiran.') }
    catch { toast.error('Kopirajte adresu stranice iz preglednika.') }
  }

  return (
    <div className="gift-studio h-[100dvh] flex flex-col lg:flex-row overflow-hidden">
      {/* 3D Preview */}
      <div ref={previewRef} className="flex-1 relative order-1 lg:order-2 min-h-0">
        <EditorModelViewer
          modelPath={catalogModelPath}
          color={productColor}
          autoRotate={false}
          interactive={false}
          dragToRotate={true}
          showShadow={false}
          className="w-full h-full"
          targetRotation={targetRotation}
          decals={viewerDecals}
          texts={viewerTexts}
        />

        {/* Top bar */}
        <div className="absolute top-3 left-2 right-2 md:top-4 md:left-4 md:right-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h1 className="text-white font-semibold bg-black/30 backdrop-blur-sm px-4 py-2 rounded-full">
              {currentProductName}
              
            </h1>
            <button
              aria-label="Boja proizvoda" onClick={() => setShowColorPicker(!showColorPicker)}
              className={`p-2 rounded-full transition-colors ${showColorPicker ? 'bg-primary-600 text-white' : 'bg-black/30 backdrop-blur-sm text-white hover:bg-black/50'}`}
            >
              <Palette className="w-5 h-5" />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <Button aria-label="Sačuvaj dizajn" onClick={handleSave} disabled={saving || uploading} className="bg-gray-700 hover:bg-gray-600 text-white rounded-full">
              <Save className={`w-4 h-4 sm:mr-2 ${saving ? 'animate-pulse' : ''}`} />
              <span className="hidden sm:inline">{saving ? 'Čuvam...' : 'Sačuvaj'}</span>
            </Button>
            <Button aria-label="Dodaj u korpu" onClick={goToCheckout} disabled={saving || uploading} className="bg-primary-600 hover:bg-primary-700 text-white rounded-full">
              <ShoppingCart className={`w-4 h-4 mr-2 ${saving ? 'animate-pulse' : ''}`} />
              <span className="hidden sm:inline">{saving ? 'Čekajte...' : 'Dodaj u korpu'}</span>
            </Button>
          </div>
        </div>

        <a href={`/gift/models/${product.slug}/license.txt`} className="absolute bottom-1 right-2 p-1 text-xs text-gray-400 underline" target="_blank" rel="noreferrer">Autor 3D modela</a>
        {/* Color picker */}
        {showColorPicker && (
          <div className="absolute bottom-4 left-4 right-4 lg:bottom-8 lg:left-8 lg:right-auto bg-black/80 backdrop-blur-lg rounded-2xl p-4 z-20">
            <div className="flex items-center justify-between mb-3">
              <span className="text-white font-medium">Boja proizvoda</span>
              <button onClick={() => setShowColorPicker(false)} className="text-white/60 hover:text-white">
                <Check className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {editorColors.map(color => (
                <button
                  key={color.value}
                  onClick={() => setProductColor(color.value)}
                  className={`w-10 h-10 rounded-full border-2 transition-all ${productColor === color.value ? 'border-primary-500 ring-2 ring-primary-500/50 scale-110' : 'border-white/20 hover:border-white/50'}`}
                  style={{ backgroundColor: color.value }}
                  title={color.name}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Controls Panel */}
      <div className="order-2 lg:order-1 bg-gray-800 flex-1 lg:flex-none lg:w-[350px] flex flex-col min-h-0 max-h-[50%] lg:max-h-full lg:h-full overflow-hidden">
        {/* Print area selector */}
        {(printAreas.length > 1 || currentGraphic || currentText) && (
          <div className="px-3 py-2 border-b border-gray-700">
            <span className="text-gray-400 text-xs mb-1 block">Zona za print:</span>
            <div className="flex gap-1.5 items-center">
              {printAreas.map(area => (
                <button
                  key={area.id}
                  onClick={() => handleAreaChange(area.id as any)}
                  className={`flex-1 py-1 px-1.5 rounded-lg text-[11px] font-medium transition-colors ${selectedArea === area.id ? 'bg-primary-600 text-white' : 'bg-gray-700 text-gray-300 hover:bg-gray-600'}`}
                >
                  {area.name}
                </button>
              ))}
              {(currentGraphic || currentText) && (
                <button onClick={handleDeleteClick} className="p-1.5 rounded-lg bg-red-500/20 text-red-400 hover:bg-red-500/30 transition-colors flex-shrink-0">
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Grid canvas */}
        <div className="flex-1 p-3 min-h-0">
          {currentGraphic && currentText && (
            <div className="flex gap-1 mb-2">
              <button onClick={() => setPositioningMode('image')} className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${positioningMode === 'image' ? 'bg-primary-600 text-white' : 'bg-gray-700 text-gray-400 hover:bg-gray-600'}`}>
                <ImageIcon className="w-3.5 h-3.5" /> Uređivanje slike
              </button>
              <button onClick={() => setPositioningMode('text')} className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${positioningMode === 'text' ? 'bg-blue-600 text-white' : 'bg-gray-700 text-gray-400 hover:bg-gray-600'}`}>
                <Type className="w-3.5 h-3.5" /> Uređivanje teksta
              </button>
            </div>
          )}

          <div
            ref={gridRef}
            className={`relative touch-none w-full ${currentGraphic && currentText ? 'h-[calc(100%-2.5rem)]' : 'h-full'} bg-gray-700/50 rounded-xl overflow-hidden cursor-crosshair select-none`}
            style={{
              backgroundImage: `linear-gradient(rgba(255,255,255,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.05) 1px, transparent 1px)`,
              backgroundSize: '20px 20px',
            }}
            onMouseDown={handleGridMouseDown} onMouseMove={handleGridMouseMove} onMouseUp={handleGridMouseUp} onMouseLeave={handleGridMouseUp}
            onTouchStart={handleGridMouseDown} onTouchMove={handleGridMouseMove} onTouchEnd={handleGridMouseUp}
          >
            {currentGraphic && (
              <div
                className={`absolute pointer-events-none transition-opacity ${positioningMode === 'image' ? 'opacity-100' : 'opacity-40'}`}
                style={{
                  left: `${currentGraphic.position.x}%`,
                  top: `${currentGraphic.position.y}%`,
                  transform: 'translate(-50%, -50%)',
                }}
              >
                <div className="relative w-8 h-8">
                  <div className="absolute left-1/2 top-0 bottom-0 w-0.5 bg-primary-500 -translate-x-1/2" />
                  <div className="absolute top-1/2 left-0 right-0 h-0.5 bg-primary-500 -translate-y-1/2" />
                  <div className="absolute left-1/2 top-1/2 w-3 h-3 border-2 border-primary-500 rounded-full -translate-x-1/2 -translate-y-1/2 bg-primary-500/30" />
                </div>
              </div>
            )}
            {currentText && (
              <div className={`absolute pointer-events-none transition-opacity ${positioningMode === 'text' ? 'opacity-100' : 'opacity-40'}`}
                style={{ left: `${currentText.position.x}%`, top: `${currentText.position.y}%`, transform: 'translate(-50%, -50%)' }}>
                <div className="relative w-8 h-8">
                  <div className="absolute left-1/2 top-0 bottom-0 w-0.5 bg-blue-500 -translate-x-1/2" />
                  <div className="absolute top-1/2 left-0 right-0 h-0.5 bg-blue-500 -translate-y-1/2" />
                  <div className="absolute left-1/2 top-1/2 w-5 h-5 border-2 border-blue-500 rounded -translate-x-1/2 -translate-y-1/2 bg-blue-500/30 flex items-center justify-center">
                    <span className="text-[10px] font-bold text-blue-200">T</span>
                  </div>
                </div>
              </div>
            )}
            {!currentGraphic && !currentText && (
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                <p className="text-gray-500 text-xs text-center px-4">Dodaj sliku ili tekst da započneš dizajniranje</p>
              </div>
            )}
          </div>
        </div>

        {/* Controls */}
        <div className="p-3 space-y-3 border-t border-gray-700">
          <div className="flex gap-2">
            <button onClick={() => fileInputRef.current?.click()} disabled={uploading}
              className="flex-1 py-3 px-3 bg-primary-600 hover:bg-primary-700 text-white rounded-full font-medium flex items-center justify-center gap-2 transition-colors text-sm disabled:opacity-50">
              {uploading ? <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> <span className="hidden sm:inline">Učitavanje...</span></> : <><ImageIcon className="w-4 h-4" /> Slika</>}
            </button>
            {areaSupportsText && (
              <button onClick={() => { if (currentText) { setEditingText(currentText); setShowTextEditor(true) } else addText() }}
                className="flex-1 py-3 px-3 bg-gray-600 hover:bg-gray-500 text-white rounded-full font-medium flex items-center justify-center gap-2 transition-colors text-sm">
                <Type className="w-4 h-4" /> {currentText ? 'Uredi tekst' : 'Tekst'}
              </button>
            )}
          </div>
          <input ref={fileInputRef} type="file" accept="image/*" onChange={handleImageUpload} className="hidden" disabled={uploading} />

          {/* Scale slider */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-gray-400">Veličina</span>
              <span className="text-xs font-mono text-white">
                {positioningMode === 'image' ? (currentGraphic ? `${currentGraphic.scale.toFixed(1)}x` : '1.0x') : (currentText ? `${currentText.fontSize}px` : '24px')}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={decreaseScale} disabled={(positioningMode === 'image' && !currentGraphic) || (positioningMode === 'text' && !currentText)}
                className="p-2 rounded-lg bg-gray-700 text-white hover:bg-gray-600 transition-colors disabled:opacity-40">
                <Minus className="w-4 h-4" />
              </button>
              <input type="range"
                min={positioningMode === 'image' ? '0.2' : '12'} max={positioningMode === 'image' ? '7' : '72'}
                step={positioningMode === 'image' ? '0.1' : '2'}
                value={positioningMode === 'image' ? (currentGraphic?.scale || 1) : (currentText?.fontSize || 24)}
                onChange={e => {
                  if (positioningMode === 'image' && currentGraphic) setGraphics(prev => ({ ...prev, [selectedArea]: { ...prev[selectedArea]!, scale: parseFloat(e.target.value) } }))
                  else if (positioningMode === 'text' && currentText) updateText({ fontSize: parseInt(e.target.value, 10) })
                }}
                disabled={(positioningMode === 'image' && !currentGraphic) || (positioningMode === 'text' && !currentText)}
                className="flex-1 h-2 bg-gray-600 rounded-full cursor-pointer disabled:opacity-40 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:bg-primary-500 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:cursor-pointer"
              />
              <button onClick={increaseScale} disabled={(positioningMode === 'image' && !currentGraphic) || (positioningMode === 'text' && !currentText)}
                className="p-2 rounded-lg bg-gray-700 text-white hover:bg-gray-600 transition-colors disabled:opacity-40">
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Design Code Modal */}
      {showCodeModal && designCode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
            className="bg-gray-800 rounded-2xl p-6 max-w-md w-full mx-4 border border-gray-700">
            <div className="text-center">
              <div className="w-16 h-16 bg-green-500/20 rounded-full flex items-center justify-center mx-auto mb-4">
                <Check className="w-8 h-8 text-green-400" />
              </div>
              <h3 className="text-xl font-bold text-white mb-2">Dizajn sačuvan!</h3>
              <p className="text-gray-400 mb-6">{cloudDrafts ? 'Podijelite link ili ga sačuvajte za nastavak uređivanja.' : 'Sačuvajte ovaj link da nastavite uređivanje u istom pregledniku.'}</p>
              <div className="bg-gray-900 rounded-xl p-4 mb-6">
                <div className="flex items-center justify-between gap-4">
                  <span className="gift-draft-code">{draftLink(designCode)}</span>
                  <button aria-label="Kopiraj link" onClick={copyCodeToClipboard} className="p-2 rounded-lg bg-gray-700 hover:bg-gray-600 text-white transition-colors">
                    <Copy className="w-5 h-5" />
                  </button>
                </div>
              </div>
              <div className="flex gap-3">
                <Button onClick={() => setShowCodeModal(false)} className="flex-1 bg-gray-700 hover:bg-gray-600 text-white">Nastavi uređivanje</Button>
                <Button onClick={() => { setShowCodeModal(false); goToCheckout() }} className="flex-1 bg-primary-600 hover:bg-primary-700 text-white">Dodaj u korpu</Button>
              </div>
            </div>
          </motion.div>
        </div>
      )}

      {/* Delete Menu Modal */}
      <AnimatePresence>
        {showDeleteMenu && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
            onClick={() => setShowDeleteMenu(false)}>
            <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}
              className="bg-gray-800 rounded-2xl p-6 max-w-sm w-full mx-4 border border-gray-700" onClick={e => e.stopPropagation()}>
              <div className="text-center">
                <div className="w-16 h-16 bg-red-500/20 rounded-full flex items-center justify-center mx-auto mb-4">
                  <Trash2 className="w-8 h-8 text-red-400" />
                </div>
                <h3 className="text-xl font-bold text-white mb-2">Šta želite obrisati?</h3>
                <div className="flex flex-col gap-3 mt-4">
                  {currentGraphic && <button onClick={deleteGraphic} className="w-full py-3 px-4 bg-red-500/20 hover:bg-red-500/30 text-red-400 rounded-xl font-medium flex items-center justify-center gap-2"><ImageIcon className="w-5 h-5" /> Obriši sliku</button>}
                  {currentText && <button onClick={deleteText} className="w-full py-3 px-4 bg-red-500/20 hover:bg-red-500/30 text-red-400 rounded-xl font-medium flex items-center justify-center gap-2"><Type className="w-5 h-5" /> Obriši tekst</button>}
                  <button onClick={() => setShowDeleteMenu(false)} className="w-full py-3 px-4 bg-gray-700 hover:bg-gray-600 text-white rounded-xl font-medium">Odustani</button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Text Editor Modal */}
      <AnimatePresence>
        {showTextEditor && editingText && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm" style={{ height: keyboardHeight > 0 ? `${viewportHeight}px` : '100%' }}
            onClick={() => setShowTextEditor(false)}>
            <div className="w-full h-full flex items-end sm:items-center justify-center">
              <motion.div initial={{ opacity: 0, y: 100 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 100 }}
                className="bg-gray-800 rounded-t-2xl sm:rounded-2xl p-4 sm:p-6 w-full sm:max-w-md sm:mx-4 border-t sm:border border-gray-700 overflow-y-auto"
                style={{ maxHeight: `${viewportHeight - 16}px` }} onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-lg font-bold text-white">Uredi tekst</h3>
                  <button onClick={() => setShowTextEditor(false)} className="p-2 text-gray-400 hover:text-white hover:bg-gray-700 rounded-lg"><X className="w-5 h-5" /></button>
                </div>
                <div className="mb-3">
                  <textarea value={editingText.content} onChange={e => updateText({ content: e.target.value })}
                    className="w-full px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white text-sm placeholder-gray-500 focus:outline-none focus:border-primary-500 resize-none overflow-hidden"
                    placeholder="Unesite tekst..." rows={1}
                    onInput={e => { const t = e.target as HTMLTextAreaElement; t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px' }}
                  />
                </div>
                <div className="mb-3 flex items-center gap-2">
                  <select value={editingText.fontFamily} onChange={e => updateText({ fontFamily: e.target.value })}
                    className="flex-1 min-w-0 px-2 pr-8 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white text-sm focus:outline-none focus:border-primary-500">
                    {fontFamilies.map(font => <option key={font.value} value={font.value}>{font.name}</option>)}
                  </select>
                  <button onClick={() => updateText({ fontWeight: editingText.fontWeight === 'bold' ? 'normal' : 'bold' })}
                    className={`p-2.5 rounded-lg transition-colors flex-shrink-0 ${editingText.fontWeight === 'bold' ? 'bg-primary-600 text-white' : 'bg-gray-700 text-gray-300 hover:bg-gray-600'}`}>
                    <Bold className="w-5 h-5" />
                  </button>
                  <button onClick={() => updateText({ fontStyle: editingText.fontStyle === 'italic' ? 'normal' : 'italic' })}
                    className={`p-2.5 rounded-lg transition-colors flex-shrink-0 ${editingText.fontStyle === 'italic' ? 'bg-primary-600 text-white' : 'bg-gray-700 text-gray-300 hover:bg-gray-600'}`}>
                    <Italic className="w-5 h-5" />
                  </button>
                  <button onClick={() => setShowTextColorPicker(prev => !prev)}
                    className={`p-2.5 rounded-lg transition-colors flex-shrink-0 relative ${showTextColorPicker ? 'bg-primary-600 text-white' : 'bg-gray-700 text-gray-300 hover:bg-gray-600'}`}>
                    <Palette className="w-5 h-5" />
                    <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-gray-800" style={{ backgroundColor: editingText.color }} />
                  </button>
                </div>
                <AnimatePresence>
                  {showTextColorPicker && (
                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden mb-3">
                      <div className="grid grid-cols-6 gap-1.5 p-2 bg-gray-900 rounded-lg border border-gray-700">
                        {textColors.map(color => (
                          <button key={color.value} onClick={() => { updateText({ color: color.value }); setShowTextColorPicker(false) }}
                            className={`w-full aspect-square rounded-lg border-2 transition-all ${editingText.color === color.value ? 'border-primary-500 ring-1 ring-primary-500/50 scale-110' : 'border-gray-600 hover:border-gray-500'}`}
                            style={{ backgroundColor: color.value }} title={color.name}
                          />
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
                <div className="mb-3">
                  <label className="text-xs text-gray-400 block mb-1">Veličina: {editingText.fontSize}px</label>
                  <input type="range" min="8" max="72" step="2" value={editingText.fontSize} onChange={e => updateText({ fontSize: parseInt(e.target.value) })}
                    className="w-full h-1.5 bg-gray-600 rounded-full cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:bg-primary-500 [&::-webkit-slider-thumb]:rounded-full"
                  />
                </div>
                <div className={`mb-4 p-4 rounded-xl border ${editingText.color === '#000000' ? 'bg-white border-gray-300' : 'bg-gray-900 border-gray-700'}`}>
                  <p className={`text-xs mb-2 ${editingText.color === '#000000' ? 'text-gray-600' : 'text-gray-500'}`}>Pregled:</p>
                  <p style={{ fontFamily: editingText.fontFamily, fontSize: `${Math.min(editingText.fontSize, 32)}px`, fontWeight: editingText.fontWeight, fontStyle: editingText.fontStyle, color: editingText.color, whiteSpace: 'pre-wrap' }} className="break-words">
                    {editingText.content || 'Vaš tekst'}
                  </p>
                </div>
                <button onClick={() => setShowTextEditor(false)} className="w-full py-3 px-4 bg-primary-600 hover:bg-primary-700 text-white rounded-xl font-medium transition-colors">Gotovo</button>
              </motion.div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

export default function GiftEditor({ product }: { product: GiftProduct }) {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-violet-500" /></div>}>
      <EditorPageInner key={product.slug} product={product} />
    </Suspense>
  )
}
