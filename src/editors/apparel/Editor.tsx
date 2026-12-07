'use client';

import { bookmarkDesign } from '@/lib/shop-client';
import { useEditorExit } from '@/lib/editor-exit'
import React, { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { motion, AnimatePresence } from 'framer-motion';
import {
  FaImage as ImageIcon,
  FaPalette as Palette,
  FaCartShopping as ShoppingCart,
  FaTrashCan as Trash2,
  FaCheck as Check,
  FaPlus as Plus,
  FaMinus as Minus,
  FaFloppyDisk as Save,
  FaCopy as Copy,
  FaFont as Type,
  FaBold as Bold,
  FaItalic as Italic,
  FaXmark as X,
  FaChevronDown as ChevronDown,
} from 'react-icons/fa6';

import { storeArtwork } from '@/lib/artwork';
import { addCartItem, getCartItem, updateCartItem } from '@/lib/cart';
import toast from 'react-hot-toast';
import type { EditorModelViewerExportApi, EditorModelViewerHandle } from './EditorModelViewer';


// Dynamic import for 3D viewer
const EditorModelViewer = dynamic(() => import('./EditorModelViewer'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full flex items-center justify-center bg-[#0b0f1a]">
      <div className="w-10 h-10 border-3 border-violet-500/30 border-t-violet-500 rounded-full animate-spin" />
    </div>
  ),
});

import { GARMENT_PRODUCT_COLORS, isDarkGarmentColor } from './garment-colors';

const productColors = GARMENT_PRODUCT_COLORS;

const GARMENT_SIZE_OPTIONS = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];

/** Native select chevron (gray-300 stroke) â€” avoids browser default arrow spacing issues. */
const SIZE_SELECT_CHEVRON_BG = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%23d1d5db' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")`;

interface GraphicItem {
  id: string;
  src: string;
  position: { x: number; y: number };
  scale: number;
  rotation: number;
  area: 'front' | 'back' | 'rightSleeve' | 'leftSleeve';
}

interface TextItem {
  id: string;
  content: string;
  position: { x: number; y: number };
  fontSize: number;
  fontFamily: string;
  fontWeight: 'normal' | 'bold';
  fontStyle: 'normal' | 'italic';
  color: string;
  area: 'front' | 'back';
}

function previewForDesign(graphics: Partial<Record<'front' | 'back' | 'rightSleeve' | 'leftSleeve', GraphicItem>>) {
  const first = Object.values(graphics).find((graphic): graphic is GraphicItem => Boolean(graphic?.src))
  return first?.src || null
}

// Text colors for the color picker
const textColors = [
  { name: 'Crna', value: '#000000' },
  { name: 'Bijela', value: '#ffffff' },
  { name: 'Crvena', value: '#ef4444' },
  { name: 'Plava', value: '#3b82f6' },
  { name: 'Zelena', value: '#10b981' },
  { name: 'Žuta', value: '#f59e0b' },
  { name: 'Ljubičasta', value: '#8b5cf6' },
  { name: 'Roza', value: '#ec4899' },
];

// Font families available
const fontFamilies = [
  { name: 'Arial', value: 'Arial' },
  { name: 'Times New Roman', value: 'Times New Roman' },
  { name: 'Georgia', value: 'Georgia' },
  { name: 'Verdana', value: 'Verdana' },
  { name: 'Courier New', value: 'Courier New' },
  { name: 'Cursive', value: 'cursive' },
  { name: 'Brush Script', value: 'Brush Script MT, cursive' },
  { name: 'Comic Sans', value: 'Comic Sans MS, cursive' },
];

// Shirt print areas

const fallbackSides = [
  { id: 'front', name: 'Prednja strana' },
  { id: 'back', name: 'Zadnja strana' },
  { id: 'leftSleeve', name: 'Lijevi rukav' },
  { id: 'rightSleeve', name: 'Desni rukav' },
] as const;

const AREA_ROTATIONS: Record<'front' | 'back' | 'leftSleeve' | 'rightSleeve', { x: number; y: number }> = {
  front: { x: 0, y: 0 },
  back: { x: 0, y: Math.PI },
  leftSleeve: { x: 0, y: Math.PI / 2 },
  rightSleeve: { x: 0, y: -Math.PI / 2 },
};

export default function EditorPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const cartId = searchParams.get('cartId');
  const loadDesignCode = searchParams.get('code');

  const catalogModelPath = '/apparel/shirt/scene.gltf';
  const printAreas = fallbackSides.map((side, index) => ({ ...side, icon: ['👕','↩','←','→'][index] }));
  const currentProductName = 'Majica';
  const currentProductPrice = 30;

  // State - graphics stored by area
  const [graphics, setGraphics] = useState<Partial<Record<'front' | 'back' | 'rightSleeve' | 'leftSleeve', GraphicItem>>>({});
  // State - texts stored by area (only front/back support text)
  const [texts, setTexts] = useState<Partial<Record<'front' | 'back', TextItem>>>({});
  const [productColor, setProductColor] = useState('#ffffff');
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [selectedArea, setSelectedArea] = useState<'front' | 'back' | 'rightSleeve' | 'leftSleeve'>('front');
  // Delete menu state
  const [showDeleteMenu, setShowDeleteMenu] = useState(false);
  // Text editing state
  const [showTextEditor, setShowTextEditor] = useState(false);
  const [editingText, setEditingText] = useState<TextItem | null>(null);
  const [showTextColorPicker, setShowTextColorPicker] = useState(false);
  const [selectedSize, setSelectedSize] = useState('');
  const { acceptLoadedDesign, acceptSavedDesign } = useEditorExit([graphics, texts, productColor, selectedSize]);
  const [sizeDropdownOpen, setSizeDropdownOpen] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(typeof window !== 'undefined' ? window.innerHeight : 800);
  // Positioning mode: which element is being positioned on the grid
  const [positioningMode, setPositioningMode] = useState<'image' | 'text'>('image');
  const [panelMinimized, setPanelMinimized] = useState(false);
  
  // Track mobile keyboard visibility via visualViewport
  useEffect(() => {
    if (!showTextEditor) {
      setKeyboardHeight(0);
      return;
    }
    const vv = window.visualViewport;
    if (!vv) {
      setViewportHeight(window.innerHeight);
      return;
    }
    
    const onResize = () => {
      const kbH = window.innerHeight - vv.height;
      setKeyboardHeight(kbH > 50 ? kbH : 0);
      setViewportHeight(vv.height);
    };
    
    vv.addEventListener('resize', onResize);
    vv.addEventListener('scroll', onResize);
    onResize();
    
    return () => {
      vv.removeEventListener('resize', onResize);
      vv.removeEventListener('scroll', onResize);
    };
  }, [showTextEditor]);

  // Lock body scroll on iOS Safari when text editor is open
  useEffect(() => {
    if (!showTextEditor) return;
    const origOverflow = document.body.style.overflow;
    const origPosition = document.body.style.position;
    const origTop = document.body.style.top;
    const origWidth = document.body.style.width;
    const scrollY = window.scrollY;
    document.body.style.overflow = 'hidden';
    document.body.style.position = 'fixed';
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = '100%';
    return () => {
      document.body.style.overflow = origOverflow;
      document.body.style.position = origPosition;
      document.body.style.top = origTop;
      document.body.style.width = origWidth;
      window.scrollTo(0, scrollY);
    };
  }, [showTextEditor]);

  // Auto-scroll focused input into view on iOS Safari
  useEffect(() => {
    if (!showTextEditor) return;
    const onFocusIn = () => {
      setTimeout(() => {
        const el = document.activeElement as HTMLElement;
        if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 300);
    };
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, [showTextEditor]);

  // Check if current area supports text (only front/back)
  const areaSupportsText = selectedArea === 'front' || selectedArea === 'back';
  
  // Get current area's text
  const currentText = areaSupportsText ? texts[selectedArea as 'front' | 'back'] : null;
  
  const targetRotation = AREA_ROTATIONS[selectedArea];
  
  const viewerDecals = useMemo(
    () => Object.values(graphics).filter(Boolean).map((graphic) => ({
      texture: graphic!.src,
      position: graphic!.position,
      scale: graphic!.scale,
      rotation: graphic!.rotation,
      area: graphic!.area,
    })),
    [graphics],
  );

  const viewerTexts = useMemo(
    () => Object.values(texts).filter(Boolean).map((text) => ({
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
  );
  
  // Get current area's graphic
  const currentGraphic = graphics[selectedArea] || null;
  
  const gridRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const viewerRef = useRef<EditorModelViewerHandle>(null);
  const exportApiRef = useRef<EditorModelViewerExportApi | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [designCode, setDesignCode] = useState<string | null>(null);
  const [showCodeModal, setShowCodeModal] = useState(false);
  
  /** Dedupes dev Strict Mode double effect + identical re-runs (same ?code=). */
  const designLoadedFromUrlRef = useRef<string | null>(null);

  useEffect(() => {
    if (!cartId || loadDesignCode) return;
    let active = true;
    getCartItem(cartId).then(item => {
      if (!active) return;
      if (item?.editor !== 'majice') throw new Error();
      const saved = item.design as {
        graphics: typeof graphics, texts: typeof texts, color: string, size: string, selectedArea: typeof selectedArea,
      };
      acceptLoadedDesign();
      setGraphics(saved.graphics); setTexts(saved.texts);
      setProductColor(saved.color); setSelectedSize(saved.size); setSelectedArea(saved.selectedArea);
    }).catch(() => { if (active) toast.error('Artikal nije pronađen u korpi.'); });
    return () => { active = false; };
  }, [cartId, loadDesignCode]);

  // Scroll lock when delete menu or text editor is open
  useEffect(() => {
    if (showDeleteMenu || showTextEditor) {
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = '';
      };
    }
  }, [showDeleteMenu, showTextEditor]);
  
  const loadSavedDesign = async (code: string) => {
    try {
      const response = await fetch(`/api/apparel/designs?code=${encodeURIComponent(code)}`);
      const data = await response.json();
      
      if (data.success && data.design) {
        const designData = data.design.design_data;
        if (designData.graphics) {
          setGraphics(designData.graphics);
        }
        if (designData.texts) {
          setTexts(designData.texts);
        }
        if (designData.color) {
          setProductColor(designData.color);
        }
        if (designData.size) {
          setSelectedSize(designData.size);
        }
        if (fallbackSides.some(side => side.id === designData.selectedArea)) setSelectedArea(designData.selectedArea);
        acceptLoadedDesign();
        setDesignCode(code);
        toast.success('Dizajn učitan!');
      } else {
        toast.error('Dizajn nije dostupan.');
      }
    } catch (error) {
      console.error('Failed to load design:', error);
      toast.error('Greška pri učitavanju dizajna');
    }
  };

  useEffect(() => {
    if (!loadDesignCode) {
      designLoadedFromUrlRef.current = null;
      return;
    }
    if (designLoadedFromUrlRef.current === loadDesignCode) return;
    designLoadedFromUrlRef.current = loadDesignCode;
    void loadSavedDesign(loadDesignCode);
  }, [loadDesignCode]);

  // Handle image upload - saves to Supabase storage
  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast.error('Molimo izaberite sliku');
      input.value = '';
      return;
    }

    setUploading(true);

    try {
      const src = await storeArtwork(file, file.name);
      setGraphics(prev => ({ ...prev, [selectedArea]: {
        id: crypto.randomUUID(), src, position: { x: 50, y: 50 },
        scale: 1, rotation: 0, area: selectedArea,
      }}));
      setPositioningMode('image');
    } catch {
      toast.error('Slika se ne može učitati.');
    } finally {
      setUploading(false);
      input.value = '';
    }
  };

  // Update area when changed
  const handleAreaChange = (area: 'front' | 'back' | 'rightSleeve' | 'leftSleeve') => {
    setSelectedArea(area);
  };

  // Handle drag on grid
  const handleGridMouseDown = (e: React.MouseEvent | React.TouchEvent) => {
    if (positioningMode === 'image' && !currentGraphic) return;
    if (positioningMode === 'text' && !currentText) return;
    setIsDragging(true);
    updatePositionFromEvent(e);
  };

  const handleGridMouseMove = (e: React.MouseEvent | React.TouchEvent) => {
    if (!isDragging) return;
    if (positioningMode === 'image' && !currentGraphic) return;
    if (positioningMode === 'text' && !currentText) return;
    updatePositionFromEvent(e);
  };

  const handleGridMouseUp = () => {
    setIsDragging(false);
  };

  const updatePositionFromEvent = (e: React.MouseEvent | React.TouchEvent) => {
    if (!gridRef.current) return;
    
    const rect = gridRef.current.getBoundingClientRect();
    let clientX: number, clientY: number;
    
    if ('touches' in e) {
      clientX = e.touches[0].clientX;
      clientY = e.touches[0].clientY;
    } else {
      clientX = e.clientX;
      clientY = e.clientY;
    }
    
    const x = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    const y = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100));
    
    if (positioningMode === 'image' && currentGraphic) {
      setGraphics(prev => ({
        ...prev,
        [selectedArea]: { ...prev[selectedArea]!, position: { x, y } }
      }));
    } else if (positioningMode === 'text' && currentText) {
      setTexts(prev => ({
        ...prev,
        [selectedArea as 'front' | 'back']: { ...prev[selectedArea as 'front' | 'back']!, position: { x, y } }
      }));
    }
  };

  // Scale controls
  const increaseScale = () => {
    if (positioningMode === 'image') {
      if (!currentGraphic) return;
      setGraphics(prev => ({
        ...prev,
        [selectedArea]: {
          ...prev[selectedArea]!,
          scale: Math.min(7, prev[selectedArea]!.scale + 0.1),
        },
      }));
    } else if (positioningMode === 'text') {
      if (!areaSupportsText || !currentText) return;
      const newSize = Math.min(72, currentText.fontSize + 2);
      updateText({ fontSize: newSize });
    }
  };

  const decreaseScale = () => {
    if (positioningMode === 'image') {
      if (!currentGraphic) return;
      setGraphics(prev => ({
        ...prev,
        [selectedArea]: {
          ...prev[selectedArea]!,
          scale: Math.max(0.2, prev[selectedArea]!.scale - 0.1),
        },
      }));
    } else if (positioningMode === 'text') {
      if (!areaSupportsText || !currentText) return;
      const newSize = Math.max(8, currentText.fontSize - 2);
      updateText({ fontSize: newSize });
    }
  };

  // Show delete menu (instead of directly deleting)
  const handleDeleteClick = () => {
    const hasGraphic = !!currentGraphic;
    const hasText = !!currentText;
    
    if (hasGraphic && hasText) {
      setShowDeleteMenu(true);
    } else if (hasGraphic) {
      deleteGraphic();
    } else if (hasText) {
      deleteText();
    }
  };

  // Delete graphic for current area
  const deleteGraphic = () => {
    setGraphics(prev => {
      const newGraphics = { ...prev };
      delete newGraphics[selectedArea];
      return newGraphics;
    });
    setShowDeleteMenu(false);
    if (currentText) {
      setPositioningMode('text');
    }
    toast.success('Slika obrisana');
  };
  
  // Delete text for current area
  const deleteText = () => {
    if (!areaSupportsText) return;
    setTexts(prev => {
      const newTexts = { ...prev };
      delete newTexts[selectedArea as 'front' | 'back'];
      return newTexts;
    });
    setShowDeleteMenu(false);
    if (currentGraphic) {
      setPositioningMode('image');
    }
    toast.success('Tekst obrisan');
  };
  
  // Add new text
  const addText = () => {
    if (!areaSupportsText) return;
    
    const isBlackProduct = isDarkGarmentColor(productColor);
    const defaultTextColor = isBlackProduct ? '#ffffff' : '#000000';
    
    const newText: TextItem = {
      id: Date.now().toString(),
      content: '',
      position: { x: 50, y: 50 },
      fontSize: 24,
      fontFamily: 'Arial',
      fontWeight: 'normal',
      fontStyle: 'normal',
      color: defaultTextColor,
      area: selectedArea as 'front' | 'back',
    };
    
    setTexts(prev => ({ ...prev, [selectedArea]: newText }));
    setEditingText(newText);
    setShowTextEditor(true);
    setPositioningMode('text');
  };
  
  // Update text properties
  const updateText = (updates: Partial<TextItem>) => {
    if (!areaSupportsText || !currentText) return;
    const updatedText = { ...currentText, ...updates };
    setTexts(prev => ({ ...prev, [selectedArea]: updatedText }));
    setEditingText(updatedText);
  };

  async function captureDesign() {
    const viewer = exportApiRef.current;
    if (!viewer && (Object.keys(graphics).length || Object.keys(texts).length)) {
      throw new Error('3D prikaz se još učitava.');
    }
    const previewImages = [];
    for (const capture of await viewer?.exportPreviewImages() ?? []) {
      const blob = await (await fetch(capture.dataUrl)).blob();
      previewImages.push({ name: capture.name, url: await storeArtwork(blob, 'preview-' + capture.name + '.png') });
    }
    const printZones = [];
    for (const zone of await viewer?.exportPrintZones() ?? []) {
      printZones.push({ name: zone.name, widthCm: zone.widthCm, heightCm: zone.heightCm, dpi: 300,
        url: await storeArtwork(zone.blob, 'print-' + zone.name + '.png') });
    }
    return { graphics, texts, color: productColor, modelPath: catalogModelPath, selectedArea, size: selectedSize,
      previewImages, printZones, productType: '3d' };
  }

  const addToCartHandler = async () => {
    if (!selectedSize) { toast.error('Veličina je obavezna.'); return; }
    setSaving(true);
    try {
      const design = await captureDesign();
      const item = {
        editHref: "/dizajniraj/majice",
        editor: 'majice', title: currentProductName, quantity: 1, unitPrice: currentProductPrice,
        preview: design.previewImages[0]?.url || previewForDesign(graphics) || undefined,
        design,
      };
      if (cartId) await updateCartItem(cartId, item);
      else await addCartItem(item);
      router.push('/korpa');
    } catch {
      toast.error('Dodavanje u korpu nije uspjelo.');
    } finally { setSaving(false); }
  };

  // Handle export ready callback
  const handleExportReady = useCallback((exportApi: EditorModelViewerExportApi) => {
    exportApiRef.current = exportApi;
  }, []);

  // Save model design
  const handleSave = async () => {
    setSaving(true);
    try {
      const designData = await captureDesign();
      const previewUrl = designData.previewImages[0]?.url || previewForDesign(graphics);

      if (designCode) {
        const response = await fetch('/api/apparel/designs', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: designCode,
            designData,
            previewUrl,
          }),
        });
        
        const data = await response.json();
        if (data.success) {
          toast.success('Dizajn ažuriran!');
          await bookmarkDesign(data.code || designCode, currentProductName);
          acceptSavedDesign();
          setShowCodeModal(true);
        } else {
          toast.error('Greška pri ažuriranju dizajna');
        }
      } else {
        const response = await fetch('/api/apparel/designs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            
            modelPath: catalogModelPath,
            productName: currentProductName,
            designData,
            previewUrl,
          }),
        });
        
        const data = await response.json();
        if (data.success && data.code) {
          setDesignCode(data.code);
          await bookmarkDesign(data.code || designCode, currentProductName);
          acceptSavedDesign();
          setShowCodeModal(true);
          toast.success('Dizajn sačuvan!');
        } else {
          toast.error('Greška pri spremanju dizajna');
        }
      }
    } catch (error) {
      console.error('Save error:', error);
      toast.error('Greška pri spremanju');
    } finally {
      setSaving(false);
    }
  };
  
  // Copy design code to clipboard
  const copyCodeToClipboard = async () => {
    if (designCode) {
      try {
        await navigator.clipboard.writeText(new URL('/dizajniraj/majice?code=' + designCode, window.location.origin).href);
        toast.success('Link kopiran!');
      } catch { toast.error('Kopirajte prikazani link ručno.'); }
    }
  };


  return (
    <div className="h-[calc(100dvh-4rem)] min-h-[540px] md:h-[calc(100dvh-5rem)] bg-[#15131b] relative overflow-hidden flex flex-col lg:block">
      {/* ── Background decoration ── */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          backgroundImage: 'radial-gradient(rgba(0,0,0,0.03) 1px, transparent 1px)',
          backgroundSize: '32px 32px',
        }}
      />
      <div className="absolute -top-32 right-1/4 w-[600px] h-[600px] bg-violet-700/30 rounded-full blur-[180px] pointer-events-none" />
      <div className="absolute bottom-0 left-0 w-[400px] h-[400px] bg-violet-700/15 rounded-full blur-[150px] pointer-events-none hidden lg:block" />

      {/* ── 3D Viewer ── */}
      {/* Mobile: top half of flex column  |  Desktop: fills area left of sidebar */}
      <div className="relative w-full h-[500px] md:h-[600px] lg:h-[700px] flex-1 min-h-0 lg:absolute lg:inset-0 lg:right-[356px]">
        <EditorModelViewer
          ref={viewerRef}
          modelPath={catalogModelPath}
          
          color={productColor}
          zoom={3}
          autoRotate={false}
          interactive={false}
          dragToRotate={true}
          showShadow={false}
          className="w-full h-full"
          onExportReady={handleExportReady}
          targetRotation={targetRotation}
          decals={viewerDecals}
          texts={viewerTexts}
        />
      </div>

      {/* ── Floating Top Bar ── */}
      <div className="absolute top-3 left-3 right-3 md:top-4 md:left-5 md:right-5 lg:right-[376px] z-20 flex items-center justify-between pointer-events-none">
        <div className="flex items-center gap-2 pointer-events-auto">
          <div className="hidden md:block bg-[#211d29]/90 backdrop-blur-xl border border-white/15 rounded-xl px-4 py-2 shadow-sm">
            <span className="text-white font-semibold text-base">
              {currentProductName}
            </span>
            {designCode && (
              <span className="ml-2 text-xs text-[#ddff00] font-mono">#{designCode?.slice(0,8)}</span>
            )}
          </div>
          <button
            onClick={() => setShowColorPicker(!showColorPicker)}
            className={`relative p-2.5 rounded-xl border transition-all ${
              showColorPicker
                ? 'bg-violet-500/20 border-violet-500/40 text-[#ddff00]'
                : 'bg-[#211d29]/90 backdrop-blur-xl border-white/15 text-zinc-300 hover:text-white hover:bg-[#211d29] shadow-sm'
            }`}
            title="Boja proizvoda"
          >
            <Palette className="w-4 h-4 md:w-5 md:h-5" />
            <span
              className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white"
              style={{ backgroundColor: productColor }}
            />
          </button>
        </div>
        <div className="flex items-center gap-2 pointer-events-auto">
          <button
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-1.5 px-2.5 py-2 sm:px-4 rounded-xl bg-[#211d29]/90 backdrop-blur-xl border border-white/15 text-zinc-200 hover:text-white hover:bg-[#211d29] transition-all text-xs sm:text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
            title="Spasi dizajn"
          >
            <Save className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap">{saving ? 'Spašavam...' : 'Spasi dizajn'}</span>
          </button>
          <button
            onClick={addToCartHandler}
            disabled={saving}
            className="flex items-center gap-1.5 px-2.5 py-2 sm:px-4 rounded-xl bg-gradient-to-r from-violet-500 to-indigo-500 hover:from-violet-600 hover:to-indigo-600 text-white transition-all text-xs sm:text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-violet-500/20"
          >
            <ShoppingCart className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap">
              {saving ? 'Čekajte...' : (cartId ? 'Ažuriraj korpu' : 'Dodaj u korpu')}
            </span>
          </button>
        </div>
      </div>

      {/* ── Size picker popup (avoids clipped dropdown inside design panel on mobile) ── */}
      <AnimatePresence>
        {sizeDropdownOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[2px] p-0 sm:p-4"
            onClick={() => setSizeDropdownOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              transition={{ type: 'spring', damping: 28, stiffness: 320 }}
              className="w-full sm:max-w-sm bg-[#211d29] rounded-t-2xl sm:rounded-2xl border border-white/15 shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-labelledby="editor-size-picker-title"
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
                <h3 id="editor-size-picker-title" className="text-base font-semibold text-white">
                  Veličina majice
                </h3>
                <button
                  type="button"
                  onClick={() => setSizeDropdownOpen(false)}
                  className="p-2 text-gray-400 hover:text-white hover:bg-[#15131b] rounded-lg transition-colors"
                  aria-label="Zatvori"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="max-h-[min(50vh,320px)] overflow-y-auto overscroll-contain py-1">
                <button
                  type="button"
                  onClick={() => { setSelectedSize(''); setSizeDropdownOpen(false); }}
                  className={`w-full text-left px-4 py-3 text-sm transition-colors ${!selectedSize ? 'bg-violet-500/20 text-[#ddff00] font-semibold' : 'text-zinc-300 hover:bg-[#25212d]'}`}
                >
                  Odaberi veličinu
                </button>
                {GARMENT_SIZE_OPTIONS.map((size) => (
                  <button
                    key={size}
                    type="button"
                    onClick={() => { setSelectedSize(size); setSizeDropdownOpen(false); }}
                    className={`w-full text-left px-4 py-3 text-sm transition-colors border-t border-gray-50 ${selectedSize === size ? 'bg-violet-500/20 text-[#ddff00] font-semibold' : 'text-white hover:bg-[#25212d]'}`}
                  >
                    {size}
                  </button>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Color Picker Overlay ── */}
      <AnimatePresence>
        {showColorPicker && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
            className="absolute top-16 md:top-[72px] left-3 md:left-5 z-30 bg-[#211d29]/95 backdrop-blur-2xl border border-white/15 rounded-2xl p-4 w-56 shadow-lg"
          >
            <div className="flex items-center justify-between mb-3">
              <span className="text-zinc-200 text-sm font-medium">Boja proizvoda</span>
              <button
                onClick={() => setShowColorPicker(false)}
                className="text-gray-400 hover:text-white transition-colors"
              >
                <Check className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              {productColors.map((color) => (
                <button
                  key={color.value}
                  onClick={() => {
                    setProductColor(color.value);
                    setShowColorPicker(false);
                  }}
                  className="group flex flex-col items-center gap-1"
                >
                  <div
                    className={`w-10 h-10 rounded-xl border-2 transition-all ${
                      productColor === color.value
                        ? 'border-violet-500 ring-2 ring-violet-500/30 scale-110'
                        : 'border-white/15 group-hover:border-gray-400'
                    }`}
                    style={{ backgroundColor: color.value }}
                  />
                  <span className="text-[10px] text-gray-400">{color.name}</span>
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Controls Panel ── */}
      {/* Mobile: bottom of flex column  |  Desktop: floating right sidebar */}
      <div className={`relative z-10 shrink-0 mx-2 mb-2 rounded-2xl border border-white/15 lg:mx-0 lg:mb-0 lg:absolute lg:top-4 lg:bottom-4 lg:right-4 lg:left-auto lg:w-[340px] bg-[#211d29]/90 backdrop-blur-2xl flex flex-col overflow-hidden transition-all duration-300 shadow-lg ${panelMinimized ? 'h-auto' : 'h-[50dvh]'} lg:h-auto`}>
        {/* Print area selector - below grid on mobile, top on desktop */}
        <div className="order-1 lg:order-1 hidden lg:block px-3 py-2 border-b border-white/15">
          <div className="flex items-center justify-between mb-1">
            <span className="text-gray-400 text-[10px] uppercase tracking-wider font-medium">Zona za print</span>
            <button
              onClick={() => setPanelMinimized(prev => !prev)}
              className="lg:hidden p-3 rounded-xl text-gray-400 hover:text-white hover:bg-[#15131b] transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
              title={panelMinimized ? 'Proširi' : 'Smanji'}
              style={{ minWidth: 44, minHeight: 44 }}
            >
              <ChevronDown className={`w-6 h-6 transition-transform duration-300 ${panelMinimized ? 'rotate-180' : ''}`} />
            </button>
          </div>
          <div className="flex gap-1.5 items-center">
            {printAreas.map((area) => (
              <button
                key={area.id}
                onClick={() => handleAreaChange(area.id as 'front' | 'back' | 'rightSleeve' | 'leftSleeve')}
                className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-medium transition-all ${
                  selectedArea === area.id
                    ? 'bg-gradient-to-r from-violet-500/90 to-indigo-500/90 text-white shadow-sm shadow-violet-500/20'
                    : 'bg-[#15131b] text-zinc-300 hover:bg-[#37323f] hover:text-zinc-100'
                }`}
              >
                {area.name}
              </button>
            ))}
            {(currentGraphic || currentText) && (
              <button
                onClick={handleDeleteClick}
                className="p-1.5 rounded-lg bg-red-500/10 text-red-400/80 hover:bg-red-500/20 hover:text-red-400 transition-all flex-shrink-0"
                title="Obriši"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* ...existing code... */}

        {/* Print area selector for mobile - below grid, above buttons */}
        <div className="order-2 lg:hidden px-3 py-2 border-b border-white/15">
          <div className="flex items-center justify-between mb-1">
            <span className="text-gray-400 text-[10px] uppercase tracking-wider font-medium">Zona za print</span>
            <button
              onClick={() => setPanelMinimized(prev => !prev)}
              className="p-3 rounded-xl text-gray-400 hover:text-white hover:bg-[#15131b] transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
              title={panelMinimized ? 'Proširi' : 'Smanji'}
              style={{ minWidth: 44, minHeight: 44 }}
            >
              <ChevronDown className={`w-6 h-6 transition-transform duration-300 ${panelMinimized ? 'rotate-180' : ''}`} />
            </button>
          </div>
          <div className="flex gap-1.5 items-center">
            {printAreas.map((area) => (
              <button
                key={area.id}
                onClick={() => handleAreaChange(area.id as 'front' | 'back' | 'rightSleeve' | 'leftSleeve')}
                className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-medium transition-all ${
                  selectedArea === area.id
                    ? 'bg-gradient-to-r from-violet-500/90 to-indigo-500/90 text-white shadow-sm shadow-violet-500/20'
                    : 'bg-[#15131b] text-zinc-300 hover:bg-[#37323f] hover:text-zinc-100'
                }`}
              >
                {area.name}
              </button>
            ))}
            {(currentGraphic || currentText) && (
              <button
                onClick={handleDeleteClick}
                className="p-1.5 rounded-lg bg-red-500/10 text-red-400/80 hover:bg-red-500/20 hover:text-red-400 transition-all flex-shrink-0"
                title="Obriši"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Position Grid */}
        <div className={`order-3 lg:order-2 flex-1 p-3 min-h-[100px] ${panelMinimized ? 'hidden lg:block' : ''}`}>
          {/* Mode toggle when both image and text exist */}
          {currentGraphic && currentText && (
            <div className="flex gap-1.5 mb-2">
              <button
                onClick={() => setPositioningMode('image')}
                className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-all ${
                  positioningMode === 'image'
                    ? 'bg-violet-500/20 text-[#ddff00] border border-violet-500/30'
                    : 'bg-[#15131b] text-gray-400 hover:bg-[#37323f] border border-transparent'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>Uređivanje slike</span>
              </button>
              <button
                onClick={() => setPositioningMode('text')}
                className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-all ${
                  positioningMode === 'text'
                    ? 'bg-blue-500/20 text-blue-500 border border-blue-500/30'
                    : 'bg-[#15131b] text-gray-400 hover:bg-[#37323f] border border-transparent'
                }`}
              >
                <Type className="w-3.5 h-3.5" />
                <span>Uređivanje teksta</span>
              </button>
            </div>
          )}

          <div
            ref={gridRef}
            className={`relative w-full ${currentGraphic && currentText ? 'h-[calc(100%-2.5rem)]' : 'h-full'} bg-[#25212d] rounded-xl overflow-hidden cursor-crosshair select-none border border-white/15`}
            style={{
              backgroundImage: `
                linear-gradient(rgba(0,0,0,0.04) 1px, transparent 1px),
                linear-gradient(90deg, rgba(0,0,0,0.04) 1px, transparent 1px)
              `,
              backgroundSize: '20px 20px',
            }}
            onMouseDown={handleGridMouseDown}
            onMouseMove={handleGridMouseMove}
            onMouseUp={handleGridMouseUp}
            onMouseLeave={handleGridMouseUp}
            onTouchStart={handleGridMouseDown}
            onTouchMove={handleGridMouseMove}
            onTouchEnd={handleGridMouseUp}
          >
            {/* Image position indicator */}
            {currentGraphic && (
              <div
                className={`absolute pointer-events-none transition-opacity ${positioningMode === 'image' ? 'opacity-100' : 'opacity-30'}`}
                style={{
                  left: `${currentGraphic.position.x}%`,
                  top: `${currentGraphic.position.y}%`,
                  transform: 'translate(-50%, -50%)',
                }}
              >
                <div className="relative w-8 h-8">
                  <div className="absolute left-1/2 top-0 bottom-0 w-0.5 bg-violet-500 -translate-x-1/2" />
                  <div className="absolute top-1/2 left-0 right-0 h-0.5 bg-violet-500 -translate-y-1/2" />
                  <div className="absolute left-1/2 top-1/2 w-3 h-3 border-2 border-violet-500 rounded-full -translate-x-1/2 -translate-y-1/2 bg-violet-500/30" />
                </div>
              </div>
            )}

            {/* Text position indicator */}
            {currentText && (
              <div
                className={`absolute pointer-events-none transition-opacity ${positioningMode === 'text' ? 'opacity-100' : 'opacity-30'}`}
                style={{
                  left: `${currentText.position.x}%`,
                  top: `${currentText.position.y}%`,
                  transform: 'translate(-50%, -50%)',
                }}
              >
                <div className="relative w-8 h-8">
                  <div className="absolute left-1/2 top-0 bottom-0 w-0.5 bg-blue-400 -translate-x-1/2" />
                  <div className="absolute top-1/2 left-0 right-0 h-0.5 bg-blue-400 -translate-y-1/2" />
                  <div className="absolute left-1/2 top-1/2 w-5 h-5 border-2 border-blue-400 rounded -translate-x-1/2 -translate-y-1/2 bg-blue-400/20 flex items-center justify-center">
                    <span className="text-[10px] font-bold text-blue-200">T</span>
                  </div>
                </div>
              </div>
            )}

            {/* Empty state */}
            {!currentGraphic && !currentText && (
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="text-center px-4">
                  <div className="w-10 h-10 mx-auto mb-2 rounded-full bg-[#15131b] flex items-center justify-center">
                    <ImageIcon className="w-5 h-5 text-gray-300" />
                  </div>
                  <p className="text-gray-400 text-xs">
                    Dodaj sliku ili tekst da zapocneš dizajniranje
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Action buttons — before grid on mobile, after grid on desktop */}
        <div className={`order-2 lg:order-3 px-3 py-2 border-b lg:border-b-0 lg:border-t border-white/15 ${panelMinimized ? 'hidden lg:block' : ''}`}>
          <div className="flex gap-2 min-w-0">
            <div className="relative w-full min-w-0 shrink basis-0 flex-1">
              <button
                type="button"
                onClick={() => setSizeDropdownOpen(prev => !prev)}
                className="w-full py-2.5 pl-3 pr-9 bg-[#25212d] border border-white/15 rounded-xl text-sm cursor-pointer focus:outline-none focus:border-violet-500/50 focus:ring-1 focus:ring-violet-500/20 transition-all text-left truncate"
              >
                <span className={selectedSize ? 'text-white' : 'text-gray-400'}>
                  {selectedSize || 'Veličina*'}
                </span>
                <ChevronDown className={`absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 transition-transform duration-200 ${sizeDropdownOpen ? 'rotate-180' : ''}`} />
              </button>
            </div>
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="min-w-0 shrink basis-0 flex-1 py-2.5 px-2 sm:px-3 bg-gradient-to-r from-violet-500 to-indigo-500 hover:from-violet-600 hover:to-indigo-600 text-white rounded-xl font-medium flex items-center justify-center gap-1.5 transition-all text-sm disabled:opacity-50 disabled:cursor-not-allowed shadow-sm shadow-violet-500/20"
            >
              {uploading ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span className="hidden sm:inline">Učitavanje...</span>
                </>
              ) : (
                <>
                  <ImageIcon className="w-4 h-4" />
                  <span>Slika</span>
                </>
              )}
            </button>
            {areaSupportsText && (
              <button
                onClick={() => {
                  if (currentText) {
                    setEditingText(currentText);
                    setShowTextEditor(true);
                  } else {
                    addText();
                  }
                }}
                className="min-w-0 shrink basis-0 flex-1 py-2.5 px-2 sm:px-3 bg-[#15131b] hover:bg-[#37323f] border border-white/15 text-zinc-100 rounded-xl font-medium flex items-center justify-center gap-1.5 transition-all text-sm"
              >
                <Type className="w-4 h-4 shrink-0" />
                <span className="truncate">{currentText ? 'Uredi tekst' : 'Tekst'}</span>
              </button>
            )}
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleImageUpload}
            className="hidden"
            disabled={uploading}
          />
        </div>

        {/* Scale slider */}
        <div className={`order-4 px-3 pb-2.5 pt-1.5 border-t border-white/15 lg:border-t-0 ${panelMinimized ? 'hidden lg:block' : ''}`}>
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-gray-400 font-medium">Uvećanje</span>
              <span className="text-[11px] font-mono text-zinc-300">
                {positioningMode === 'image'
                  ? currentGraphic
                    ? `${currentGraphic.scale.toFixed(1)}x`
                    : '1.0x'
                  : currentText
                    ? `${currentText.fontSize}pt`
                    : '24pt'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={decreaseScale}
                disabled={
                  (positioningMode === 'image' && !currentGraphic) ||
                  (positioningMode === 'text' && !currentText)
                }
                className="p-1.5 rounded-lg bg-[#15131b] text-zinc-300 hover:bg-[#37323f] hover:text-zinc-100 transition-all disabled:opacity-30 disabled:cursor-not-allowed"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <input
                type="range"
                min={positioningMode === 'image' ? '0.2' : '12'}
                max={positioningMode === 'image' ? '7' : '72'}
                step={positioningMode === 'image' ? '0.1' : '2'}
                value={
                  positioningMode === 'image'
                    ? currentGraphic?.scale || 1
                    : currentText?.fontSize || 24
                }
                onChange={(e) => {
                  if (positioningMode === 'image') {
                    const newScale = parseFloat(e.target.value);
                    if (currentGraphic) {
                      setGraphics(prev => ({
                        ...prev,
                        [selectedArea]: { ...prev[selectedArea]!, scale: newScale },
                      }));
                    }
                  } else if (positioningMode === 'text') {
                    const newSize = parseInt(e.target.value, 10);
                    if (areaSupportsText && currentText) {
                      updateText({ fontSize: newSize });
                    }
                  }
                }}
                disabled={
                  (positioningMode === 'image' && !currentGraphic) ||
                  (positioningMode === 'text' && !currentText)
                }
                className="flex-1 h-1.5 bg-[#37323f] rounded-full cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:bg-gradient-to-r [&::-webkit-slider-thumb]:from-violet-500 [&::-webkit-slider-thumb]:to-indigo-500 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:shadow-md [&::-webkit-slider-thumb]:shadow-violet-500/30 [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:bg-violet-500 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:cursor-pointer"
              />
              <button
                onClick={increaseScale}
                disabled={
                  (positioningMode === 'image' && !currentGraphic) ||
                  (positioningMode === 'text' && !currentText)
                }
                className="p-1.5 rounded-lg bg-[#15131b] text-zinc-300 hover:bg-[#37323f] hover:text-zinc-100 transition-all disabled:opacity-30 disabled:cursor-not-allowed"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ── Design Code Modal ── */}
      <AnimatePresence>
        {showCodeModal && designCode && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-md"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="bg-[#211d29] rounded-2xl p-6 max-w-md w-full mx-4 border border-white/15 shadow-2xl"
            >
              <div className="text-center">
                <div className="w-16 h-16 bg-green-500/10 rounded-2xl flex items-center justify-center mx-auto mb-4 border border-green-500/20">
                  <Check className="w-8 h-8 text-green-400" />
                </div>
                <h3 className="text-xl font-bold text-white mb-2">Dizajn sačuvan!</h3>
                <p className="text-zinc-300 mb-6 text-sm">
                  Koristite ovaj kod da nastavite uređivanje dizajna kasnije:
                </p>

                <div className="bg-[#25212d] border border-white/15 rounded-xl p-4 mb-6">
                  <div className="flex items-center justify-between gap-4">
                    <span className="break-all text-sm font-mono font-bold text-transparent bg-clip-text bg-gradient-to-r from-violet-500 to-indigo-500 tracking-wider">
                      {designCode}
                    </span>
                    <button
                      onClick={copyCodeToClipboard}
                      className="p-2.5 rounded-xl bg-[#15131b] hover:bg-[#37323f] text-zinc-300 hover:text-zinc-100 transition-all border border-white/15"
                      title="Kopiraj link"
                    >
                      <Copy className="w-5 h-5" />
                    </button>
                  </div>
                </div>

                <p className="text-sm text-gray-400 mb-6">
                  Ponovo otvorite dizajn putem ovog linka: <br />
                  <code className="break-all text-[#ddff00]">/dizajniraj/majice?code={designCode}</code>
                </p>

                <div className="flex gap-3">
                  <button
                    onClick={() => setShowCodeModal(false)}
                    className="flex-1 py-3 px-4 bg-[#15131b] hover:bg-[#37323f] border border-white/15 text-zinc-100 rounded-xl font-medium transition-all"
                  >
                    Nastavi uređivanje
                  </button>
                  <button
                    onClick={() => {
                      setShowCodeModal(false);
                      addToCartHandler();
                    }}
                    className="flex-1 py-3 px-4 bg-gradient-to-r from-violet-500 to-indigo-500 hover:from-violet-600 hover:to-indigo-600 text-white rounded-xl font-semibold transition-all shadow-lg shadow-violet-500/20"
                  >
                    {(cartId ? 'Ažuriraj korpu' : 'Dodaj u korpu')}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Delete Menu Modal ── */}
      <AnimatePresence>
        {showDeleteMenu && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-md"
            onClick={() => setShowDeleteMenu(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="bg-[#211d29] rounded-2xl p-6 max-w-sm w-full mx-4 border border-white/15 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="text-center">
                <div className="w-16 h-16 bg-red-500/10 rounded-2xl flex items-center justify-center mx-auto mb-4 border border-red-500/20">
                  <Trash2 className="w-8 h-8 text-red-400" />
                </div>
                <h3 className="text-xl font-bold text-white mb-2">Šta želite obrisati?</h3>
                <p className="text-zinc-300 mb-6 text-sm">
                  Izaberite šta želite ukloniti sa ove strane
                </p>

                <div className="flex flex-col gap-3">
                  {currentGraphic && (
                    <button
                      onClick={deleteGraphic}
                      className="w-full py-3 px-4 bg-red-500/10 hover:bg-red-500/20 text-red-400 rounded-xl font-medium flex items-center justify-center gap-2 transition-all border border-red-500/10 hover:border-red-500/20"
                    >
                      <ImageIcon className="w-5 h-5" />
                      Obriši sliku
                    </button>
                  )}
                  {currentText && (
                    <button
                      onClick={deleteText}
                      className="w-full py-3 px-4 bg-red-500/10 hover:bg-red-500/20 text-red-400 rounded-xl font-medium flex items-center justify-center gap-2 transition-all border border-red-500/10 hover:border-red-500/20"
                    >
                      <Type className="w-5 h-5" />
                      Obriši tekst
                    </button>
                  )}
                  <button
                    onClick={() => setShowDeleteMenu(false)}
                    className="w-full py-3 px-4 bg-[#15131b] hover:bg-[#37323f] text-zinc-100 rounded-xl font-medium transition-all border border-white/15"
                  >
                    Odustani
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Text Editor Modal ── */}
      <AnimatePresence>
        {showTextEditor && editingText && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/30 backdrop-blur-md"
            style={{
              height: keyboardHeight > 0 ? `${viewportHeight}px` : '100%',
            }}
            onClick={() => setShowTextEditor(false)}
          >
            <div className="w-full h-full flex items-end sm:items-center justify-center">
              <motion.div
                initial={{ opacity: 0, y: 100 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 100 }}
                className="bg-[#211d29] rounded-t-2xl sm:rounded-2xl p-4 sm:p-6 w-full sm:max-w-md sm:mx-4 border-t sm:border border-white/15 overflow-y-auto modal-scroll-content shadow-2xl"
                style={{
                  maxHeight: `${viewportHeight - 16}px`,
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-lg font-bold text-white">Uredi tekst</h3>
                  <button
                    onClick={() => setShowTextEditor(false)}
                    className="p-2 text-gray-400 hover:text-white hover:bg-[#15131b] rounded-xl transition-all"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Text input */}
                <div className="mb-3">
                  <textarea
                    value={editingText.content}
                    onChange={(e) => updateText({ content: e.target.value })}
                    className="w-full px-3 py-2.5 bg-[#25212d] border border-white/15 rounded-xl text-white text-sm placeholder-gray-400 focus:outline-none focus:border-violet-500/50 focus:ring-1 focus:ring-violet-500/20 resize-none overflow-hidden transition-all"
                    placeholder="Unesite tekst..."
                    rows={1}
                    onInput={(e) => {
                      const target = e.target as HTMLTextAreaElement;
                      target.style.height = 'auto';
                      target.style.height = target.scrollHeight + 'px';
                    }}
                  />
                </div>

                {/* Font family + B/I/Color in one row */}
                <div className="mb-3 flex items-center gap-2">
                  <select
                    value={editingText.fontFamily}
                    onChange={(e) => updateText({ fontFamily: e.target.value })}
                    className="flex-1 min-w-0 px-2 pr-8 py-2 bg-[#25212d] border border-white/15 rounded-xl text-white text-sm focus:outline-none focus:border-violet-500/50 transition-all"
                  >
                    {fontFamilies.map((font) => (
                      <option key={font.value} value={font.value}>{font.name}</option>
                    ))}
                  </select>
                  <button
                    onClick={() => updateText({ fontWeight: editingText.fontWeight === 'bold' ? 'normal' : 'bold' })}
                    className={`p-2.5 rounded-xl transition-all flex-shrink-0 ${
                      editingText.fontWeight === 'bold'
                        ? 'bg-violet-500/20 text-[#ddff00] border border-violet-500/30'
                        : 'bg-[#15131b] text-zinc-300 hover:bg-[#37323f] border border-white/15'
                    }`}
                    title="Bold"
                  >
                    <Bold className="w-5 h-5" />
                  </button>
                  <button
                    onClick={() => updateText({ fontStyle: editingText.fontStyle === 'italic' ? 'normal' : 'italic' })}
                    className={`p-2.5 rounded-xl transition-all flex-shrink-0 ${
                      editingText.fontStyle === 'italic'
                        ? 'bg-violet-500/20 text-[#ddff00] border border-violet-500/30'
                        : 'bg-[#15131b] text-zinc-300 hover:bg-[#37323f] border border-white/15'
                    }`}
                    title="Italic"
                  >
                    <Italic className="w-5 h-5" />
                  </button>
                  <button
                    onClick={() => setShowTextColorPicker(prev => !prev)}
                    className={`p-2.5 rounded-xl transition-all flex-shrink-0 relative ${
                      showTextColorPicker
                        ? 'bg-violet-500/20 text-[#ddff00] border border-violet-500/30'
                        : 'bg-[#15131b] text-zinc-300 hover:bg-[#37323f] border border-white/15'
                    }`}
                    title="Boja teksta"
                  >
                    <Palette className="w-5 h-5" />
                    <span
                      className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-white"
                      style={{ backgroundColor: editingText.color }}
                    />
                  </button>
                </div>

                {/* Color palette (collapsible) */}
                <AnimatePresence>
                  {showTextColorPicker && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2 }}
                      className="overflow-hidden mb-3"
                    >
                      <div className="grid grid-cols-6 gap-1.5 p-2.5 bg-[#25212d] rounded-xl border border-white/15">
                        {textColors.map((color) => (
                          <button
                            key={color.value}
                            onClick={() => {
                              updateText({ color: color.value });
                              setShowTextColorPicker(false);
                            }}
                            className={`w-full aspect-square rounded-lg border-2 transition-all ${
                              editingText.color === color.value
                                ? 'border-violet-500 ring-1 ring-violet-500/30 scale-110'
                                : 'border-white/15 hover:border-gray-400'
                            }`}
                            style={{ backgroundColor: color.value }}
                            title={color.name}
                          />
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Font size */}
                <div className="mb-3">
                  <label className="text-[11px] text-gray-400 block mb-1.5 font-medium">Veličina: {editingText.fontSize}pt</label>
                  <input
                    type="range"
                    min="8"
                    max="72"
                    step="2"
                    value={editingText.fontSize}
                    onChange={(e) => updateText({ fontSize: parseInt(e.target.value) })}
                    className="w-full h-1.5 bg-[#37323f] rounded-full cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:bg-gradient-to-r [&::-webkit-slider-thumb]:from-violet-500 [&::-webkit-slider-thumb]:to-indigo-500 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:shadow-md [&::-webkit-slider-thumb]:shadow-violet-500/30"
                  />
                </div>

                {/* Preview */}
                <div
                  className={`mb-4 p-4 rounded-xl border ${
                    editingText.color === '#000000'
                      ? 'bg-[#211d29]/90 border-white/15'
                      : 'bg-[#25212d] border-white/15'
                  }`}
                >
                  <p className={`text-[10px] uppercase tracking-wider mb-2 font-medium ${editingText.color === '#000000' ? 'text-gray-400' : 'text-gray-400'}`}>Pregled</p>
                  <p
                    style={{
                      fontFamily: editingText.fontFamily,
                      fontSize: `${Math.min(editingText.fontSize, 32)}pt`,
                      fontWeight: editingText.fontWeight,
                      fontStyle: editingText.fontStyle,
                      color: editingText.color,
                      whiteSpace: 'pre-wrap',
                    }}
                    className="break-words"
                  >
                    {editingText.content || 'Vaš tekst'}
                  </p>
                </div>

                {/* Done button */}
                <button
                  onClick={() => setShowTextEditor(false)}
                  className="w-full py-3 px-4 bg-gradient-to-r from-violet-500 to-indigo-500 hover:from-violet-600 hover:to-indigo-600 text-white rounded-xl font-semibold transition-all shadow-lg shadow-violet-500/20"
                >
                  Gotovo
                </button>
              </motion.div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
