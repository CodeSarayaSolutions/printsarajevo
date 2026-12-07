'use client';

import { bookmarkDesign } from '@/lib/shop-client';
import { isProductListed } from '@/lib/product-visibility'
import { useEditorExit } from '@/lib/editor-exit'
import React, { useState, useRef, useCallback, useEffect } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Image as ImageIcon,
  Palette,
  ShoppingCart,
  Trash2,
  Check,
  Plus,
  Minus,
  Save,
  Copy,
  Download,
  Type,
  Bold,
  Italic,
  X,
} from 'lucide-react';
import { Button } from '@/editors/bsc/components/ui/Button';
import { useCart } from '@/editors/bsc/context/CartContext';
import { fetchProductByModelPath, EditorProduct, modelNames } from '@/editors/bsc/lib/data-fetching';
import toast from 'react-hot-toast';
import type { EditorModelViewerExportApi, EditorModelViewerHandle } from '@/editors/bsc/components/3d/EditorModelViewer';

// Dynamic import for 3D viewer
const EditorModelViewer = dynamic(() => import('@/editors/bsc/components/3d/EditorModelViewer'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full flex items-center justify-center bg-zinc-900">
      <div className="animate-pulse text-4xl">🎨</div>
    </div>
  ),
});

// Product colors
const productColors = [
  { name: 'Bijela', value: '#ffffff' },
  { name: 'Crna', value: '#1a1a1a' },
  { name: 'Crvena', value: '#ef4444' },
  { name: 'Plava', value: '#3b82f6' },
  { name: 'Zelena', value: '#10b981' },
  { name: 'Žuta', value: '#f59e0b' },
];

const GARMENT_SIZE_OPTIONS = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];

/** Native select chevron (zinc-300 stroke) — avoids browser default arrow spacing issues. */
const SIZE_SELECT_CHEVRON_BG = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%23d1d5db' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")`;

interface GraphicItem {
  id: string;
  src: string;
  position: { x: number; y: number };
  scale: number;
  rotation: number;
  area: 'front' | 'brim' | 'back' | 'rightSleeve' | 'leftSleeve';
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
  area: 'front' | 'brim' | 'back';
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

// Print area options per model type
const modelPrintAreas: Record<string, { id: string; name: string; icon: string }[]> = {
  '/bsc/shirt/scene.gltf': [
    { id: 'front', name: 'Prednja', icon: '👕' },
    { id: 'back', name: 'Zadnja', icon: '🔙' },
    { id: 'leftSleeve', name: 'L rukav', icon: '💪' },
    { id: 'rightSleeve', name: 'D rukav', icon: '💪' },
  ],
  '/bsc/badge/scene.gltf': [
    { id: 'front', name: 'Prednja', icon: '🔘' },
  ],
  '/bsc/cup/scene.gltf': [
    { id: 'front', name: 'Prednja', icon: '☕' },
  ],
  '/bsc/lighter/scene.gltf': [
    { id: 'front', name: 'Prednja', icon: '🔥' },
  ],
  '/bsc/cap/scene.gltf': [
    { id: 'front', name: 'Prednja', icon: '🧢' }, { id: 'brim', name: 'Šilt', icon: '🧢' },
  ],
  '/bsc/pen/scene.gltf': [
    { id: 'front', name: 'Prednja', icon: '✏️' },
  ],
  '/bsc/bag/scene.gltf': [
    { id: 'front', name: 'Prednja', icon: '👜' },
    { id: 'back', name: 'Zadnja', icon: '🔙' },
  ],
  '/bsc/hoodie/scene.gltf': [
    { id: 'front', name: 'Prednja', icon: '🧥' },
    { id: 'back', name: 'Zadnja', icon: '🔙' },
    { id: 'leftSleeve', name: 'L rukav', icon: '💪' },
    { id: 'rightSleeve', name: 'D rukav', icon: '💪' },
  ],
  // Default for other models - just front
  'default': [
    { id: 'front', name: 'Prednja', icon: '📍' },
  ],
};

export default function EditorPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  // Use shirt model with proper .bin file
  const modelPath = searchParams.get('model') || '/bsc/shirt/scene.gltf';
  const loadDesignCode = searchParams.get('code');

  
  // Database product state
  const [dbProduct, setDbProduct] = useState<EditorProduct | null>(null);
  const [loadingProduct, setLoadingProduct] = useState(true);
  
  // Fetch product from database on mount
  useEffect(() => {
    async function loadProduct() {
      const product = await fetchProductByModelPath(modelPath);
      // Redirect to home if product is inactive or not found
      if (!product || product.isActive === false) {
        router.replace('/');
        return;
      }
      setDbProduct(product);
      // Loading a saved design by ?code= sets color from design_data — don't overwrite with DB default
      if (product?.color && !loadDesignCode && !searchParams.get('cartId')) {
        acceptLoadedDesign();
        setProductColor(product.color);
      }
      setLoadingProduct(false);
    }
    loadProduct();
  }, [modelPath, loadDesignCode, router]);
  
  // Use database zoom if available, otherwise fall back to static
  const currentProductName = dbProduct?.name || 'Editor';
  const currentProductId = dbProduct?.id || null;

  // State - graphics stored by area
  const [graphics, setGraphics] = useState<Partial<Record<'front' | 'brim' | 'back' | 'rightSleeve' | 'leftSleeve', GraphicItem>>>({});
  // State - texts stored by area (only front/back support text)
  const [texts, setTexts] = useState<Partial<Record<'front' | 'brim' | 'back', TextItem>>>({});
  const [productColor, setProductColor] = useState('#ffffff');
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [selectedArea, setSelectedArea] = useState<'front' | 'brim' | 'back' | 'rightSleeve' | 'leftSleeve'>('front');
  // Delete menu state
  const [showDeleteMenu, setShowDeleteMenu] = useState(false);
  // Text editing state
  const [showTextEditor, setShowTextEditor] = useState(false);
  const [editingText, setEditingText] = useState<TextItem | null>(null);
  const [showTextColorPicker, setShowTextColorPicker] = useState(false);
  const [selectedSize, setSelectedSize] = useState('');
  const { acceptLoadedDesign, acceptSavedDesign } = useEditorExit([graphics, texts, productColor, selectedSize]);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(typeof window !== 'undefined' ? window.innerHeight : 800);
  // Positioning mode: which element is being positioned on the grid
  const [positioningMode, setPositioningMode] = useState<'image' | 'text'>('image');
  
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
  const areaSupportsText = selectedArea === 'brim' || selectedArea === 'front' || selectedArea === 'back';
  
  // Get current area's text
  const currentText = areaSupportsText ? texts[selectedArea as 'front' | 'brim' | 'back'] : null;
  
  // Target rotation based on selected area (only for shirt model)
  const areaRotations: Record<string, { x: number; y: number }> = {
    'front': { x: 0, y: 0 },
    brim: { x: 1, y: 0 },
    'back': { x: 0, y: Math.PI }, // 180 degrees
    'leftSleeve': { x: 0, y: Math.PI / 2 }, // 90 degrees
    'rightSleeve': { x: 0, y: -Math.PI / 2 }, // -90 degrees
  };
  const modelsWithAreaRotation = ['shirt', 'bag', 'hoodie', 'cap'];
  const supportsAreaRotation = modelsWithAreaRotation.some(m => modelPath.includes(m));
  const mugGraphic = modelPath.includes('/cup/') ? graphics.front : undefined
  // The mug UV print center sits slightly off the model's side axis.
  const targetRotation = mugGraphic
    ? { x: 0, y: Math.PI / 2 - 0.15, key: mugGraphic.id }
    : supportsAreaRotation ? areaRotations[selectedArea] : undefined;
  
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
  
  // Cart context
  const { addItem, getItemById, updateItemDesign } = useCart();
  const requiresSizeSelection =
    modelPath === '/bsc/shirt/scene.gltf' || modelPath === '/bsc/hoodie/scene.gltf';
  
  // Edit mode - when editing an existing cart item
  const editItemId = searchParams.get('cartId');
  const [isEditMode, setIsEditMode] = useState(false);
  
  // Prevent body scroll on mobile (but allow sliders and interactive elements)
  useEffect(() => {
    // Only on mobile (no navbar)
    const isMobile = window.innerWidth < 768;
    if (isMobile) {
      // Lock both html and body
      document.documentElement.style.overflow = 'hidden';
      document.documentElement.style.height = '100%';
      document.body.style.overflow = 'hidden';
      document.body.style.position = 'fixed';
      document.body.style.width = '100%';
      document.body.style.height = '100%';
      document.body.style.top = '0';
      document.body.style.left = '0';
      // Prevent touch scrolling except on interactive elements
      const preventScroll = (e: TouchEvent) => {
        const target = e.target as HTMLElement;
        // Allow touch on inputs, buttons, and their children
        if (target.closest('input, button, [role="slider"]')) {
          return;
        }
        e.preventDefault();
      };
      document.body.addEventListener('touchmove', preventScroll, { passive: false });
      return () => {
        document.documentElement.style.overflow = '';
        document.documentElement.style.height = '';
        document.body.style.overflow = '';
        document.body.style.position = '';
        document.body.style.width = '';
        document.body.style.height = '';
        document.body.style.top = '';
        document.body.style.left = '';
        document.body.removeEventListener('touchmove', preventScroll);
      };
    }
    return () => {};
  }, []);
  
  /** Dedupes dev Strict Mode double effect + identical re-runs (same ?code=). */
  const designLoadedFromUrlRef = useRef<string | null>(null);

  // Load cart item design when editing — sync ?model= from cart so viewer matches product (hoodie vs shirt)
  useEffect(() => {
    if (!editItemId) return;
    const cartItem = getItemById(editItemId);
    if (!cartItem) return;
    const cartModel =
      cartItem.modelPath ||
      (cartItem.customization as { modelPath?: string } | undefined)?.modelPath;
    if (cartModel && cartModel !== modelPath) {
      router.replace(
        `/studio/bsc?cartId=${encodeURIComponent(editItemId)}&model=${encodeURIComponent(cartModel)}`
      );
      return;
    }
    if (cartItem.customization) {
      acceptLoadedDesign();
      if (cartItem.customization.graphics) {
        setGraphics(cartItem.customization.graphics as Partial<Record<'front' | 'brim' | 'back' | 'rightSleeve' | 'leftSleeve', GraphicItem>>);
      }
      if (cartItem.customization.texts) {
        setTexts(cartItem.customization.texts as Partial<Record<'front' | 'brim' | 'back', TextItem>>);
      }
      if (cartItem.color) {
        setProductColor(cartItem.color);
      }
      if (cartItem.size) {
        setSelectedSize(cartItem.size);
      }
      if (cartItem.customization.designCode) {
        setDesignCode(cartItem.customization.designCode);
      }
      setIsEditMode(true);
    }
  }, [editItemId, getItemById, modelPath, router]);
  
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
      const response = await fetch(`/api/bsc/designs?code=${code}`);
      const data = await response.json();
      
      if (data.success && data.design) {
        const designData = data.design.design_data;
        // design_data includes modelPath — URL must match or viewer defaults to shirt
        if (designData.modelPath && typeof designData.modelPath === 'string') {
          router.replace(
            `/studio/bsc?model=${encodeURIComponent(designData.modelPath)}&code=${encodeURIComponent(code)}`
          );
        }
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
        acceptLoadedDesign();
        setDesignCode(code);
        toast.success('Dizajn učitan!');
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

  // Handle image upload - now saves to Supabase storage
  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast.error('Molimo izaberite sliku');
      input.value = '';
      return;
    }

    // Show loading state
    setUploading(true);

    try {
      // Upload to Supabase storage
      const formData = new FormData();
      formData.append('file', file);
      formData.append('folder', 'graphics');

      const data = process.env.NEXT_PUBLIC_ARTWORK_STORAGE === "bucket" && process.env.NEXT_PUBLIC_SUPABASE_URL
        ? await (await fetch('/api/bsc/upload', { method: 'POST', body: formData })).json()
        : { success: false };

      if (data.success) {
        const newGraphic: GraphicItem = {
          id: Date.now().toString(),
          src: data.url, // Use the Supabase URL
          position: { x: 50, y: 50 },
          scale: 1,
          rotation: 0,
          area: selectedArea,
        };
        setGraphics(prev => ({ ...prev, [selectedArea]: newGraphic }));
        // Switch to image positioning mode
        setPositioningMode('image');
      } else {
        // Fallback to local data URL if upload fails
        if (data.error) console.warn('Upload failed, using local data URL:', data.error);
        const reader = new FileReader();
        reader.onload = (event) => {
          const newGraphic: GraphicItem = {
            id: Date.now().toString(),
            src: event.target?.result as string,
            position: { x: 50, y: 50 },
            scale: 1,
            rotation: 0,
            area: selectedArea,
          };
          setGraphics(prev => ({ ...prev, [selectedArea]: newGraphic }));
          // Switch to image positioning mode
          setPositioningMode('image');
        };
        reader.readAsDataURL(file);
      }
    } catch (error) {
      console.error('Upload error:', error);
      // Fallback to local data URL
      const reader = new FileReader();
      reader.onload = (event) => {
        const newGraphic: GraphicItem = {
          id: Date.now().toString(),
          src: event.target?.result as string,
          position: { x: 50, y: 50 },
          scale: 1,
          rotation: 0,
          area: selectedArea,
        };
        setGraphics(prev => ({ ...prev, [selectedArea]: newGraphic }));
        // Switch to image positioning mode
        setPositioningMode('image');
      };
      reader.readAsDataURL(file);
    } finally {
      setUploading(false);
      input.value = '';
    }
  };

  // Update area when changed
  const handleAreaChange = (area: 'front' | 'brim' | 'back' | 'rightSleeve' | 'leftSleeve') => {
    setSelectedArea(area);
    // No need to reset - each area has its own graphic
  };

  // Handle drag on grid
  const handleGridMouseDown = (e: React.MouseEvent | React.TouchEvent) => {
    // Check if we have something to position based on mode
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
        [selectedArea as 'front' | 'brim' | 'back']: { ...prev[selectedArea as 'front' | 'brim' | 'back']!, position: { x, y } }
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
    // If only image or only text exists, delete directly
    const hasGraphic = !!currentGraphic;
    const hasText = !!currentText;
    
    if (hasGraphic && hasText) {
      // Show menu to choose what to delete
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
    // Switch to text mode if text still exists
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
      delete newTexts[selectedArea as 'front' | 'brim' | 'back'];
      return newTexts;
    });
    setShowDeleteMenu(false);
    // Switch to image mode if image still exists
    if (currentGraphic) {
      setPositioningMode('image');
    }
    toast.success('Tekst obrisan');
  };
  
  // Add new text
  const addText = () => {
    if (!areaSupportsText) return;
    
    // Determine default text color based on product color
    const isBlackProduct = productColor.toLowerCase() === '#000000' || 
                           productColor.toLowerCase() === '#1a1a1a' ||
                           productColor.toLowerCase() === 'black';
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
      area: selectedArea as 'front' | 'brim' | 'back',
    };
    
    setTexts(prev => ({ ...prev, [selectedArea]: newText }));
    setEditingText(newText);
    setShowTextEditor(true);
    // Switch to text positioning mode
    setPositioningMode('text');
  };
  
  // Update text properties
  const updateText = (updates: Partial<TextItem>) => {
    if (!areaSupportsText || !currentText) return;
    const updatedText = { ...currentText, ...updates };
    setTexts(prev => ({ ...prev, [selectedArea]: updatedText }));
    setEditingText(updatedText);
  };

  const uploadGeneratedImage = useCallback(async (dataUrl: string, fileName: string, maxSizeMB = 80) => {
    if ((!process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_ARTWORK_STORAGE !== "bucket")) return dataUrl;
    const blob = await (await fetch(dataUrl)).blob();
    const file = new File([blob], `${fileName}.png`, { type: 'image/png' });
    const formData = new FormData();
    formData.append('file', file);
    formData.append('folder', 'graphics');
    formData.append('maxSizeMB', String(maxSizeMB));

    const response = await fetch('/api/bsc/upload', {
      method: 'POST',
      body: formData,
    });

    const data = await response.json();
    if (!data.success) {
      throw new Error(data.error || 'Upload failed');
    }

    return data.url as string;
  }, []);

  const buildDesignAssets = useCallback(async () => {
    const exportApi = exportApiRef.current;
    if (!exportApi) {
      return { previewUrl: null, previewImages: [] };
    }

    // Only generate lightweight previews at checkout.
    // Print zone PNGs are generated on-demand when admin clicks download — not here.
    const previewCaptures = await exportApi.exportPreviewImages();

    const uploadedPreviewImages = await Promise.all(
      previewCaptures.map(async (capture) => ({
        name: capture.name,
        url: await uploadGeneratedImage(capture.dataUrl, `preview-${capture.name}-${Date.now()}`, 20),
      }))
    );

    const previewUrl = uploadedPreviewImages.find((image) => image.name === 'front')?.url
      || uploadedPreviewImages[0]?.url
      || null;

    return {
      previewUrl,
      previewImages: uploadedPreviewImages,
    };
  }, [uploadGeneratedImage]);

  // Go to checkout
  const goToCheckout = async () => {
    if (requiresSizeSelection && !selectedSize) {
      toast.error('Veličina je obavezna.');
      return;
    }

    setSaving(true);
    try {
      const assets = await buildDesignAssets();

      {
        // Collect all graphics images from all areas
        const allGraphicImages = Object.values(graphics)
          .filter((g): g is GraphicItem => g !== undefined && g !== null)
          .map(g => g.src);
        
        const customization = {
          image: assets.previewUrl || allGraphicImages[0],
          previewImage: assets.previewUrl || allGraphicImages[0],
          allImages: allGraphicImages,
          designCode: designCode || undefined,
          graphics: graphics, // Full graphics data with positions
          texts: texts, // Text data with styling
          previewImages: assets.previewImages,
          productType: '3d' as const,
          modelPath: modelPath, // Persist with order so admin 3D viewer matches designed product
        };
        
        if ((isEditMode || editItemId) && editItemId) {
          // Update existing cart item
          await updateItemDesign(editItemId, productColor, customization, selectedSize || undefined);
          toast.success('Dizajn ažuriran!');
        } else {
          // Add new item to cart
          await addItem(
            {
              productId: String(currentProductId || 'custom'),
              productName: currentProductName || 'Personalizirani proizvod',
              productImage: '/bsc/placeholder.jpg',
              productSlug: 'personalized-product',
              color: productColor,
              size: selectedSize || undefined,
              quantity: 1,
              unitPrice: dbProduct?.price ?? 0,
              isPersonalized: true,
              modelPath: modelPath,
              customization,
            },
            { openCart: false }
          );
          toast.success('Proizvod dodan u korpu!');
        }
        
        router.push('/korpa');
      }
    } catch (error) {
      console.error('Checkout error:', error);
      toast.error('Greška pri procesuiranju');
    } finally {
      setSaving(false);
    }
  };

  // Handle export ready callback
  const handleExportReady = useCallback((exportApi: EditorModelViewerExportApi) => {
    exportApiRef.current = exportApi;
  }, []);

  // Save model design
  const handleSave = async () => {
    setSaving(true);
    try {
      const assets = await buildDesignAssets();
      const designData = {
        graphics,
        texts,
        color: productColor,
        modelPath: modelPath,
        selectedArea,
        size: selectedSize || undefined,
        previewImages: assets.previewImages,
      };

      // Update existing design or create new one
      if (designCode) {
        const response = await fetch('/api/bsc/designs', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: designCode,
            designData,
            previewUrl: assets.previewUrl,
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
        const response = await fetch('/api/bsc/designs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            productId: currentProductId || null,
            modelPath: modelPath,
            productName: currentProductName,
            designData,
            previewUrl: assets.previewUrl,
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
          toast.error('Greška pri čuvanju dizajna');
        }
      }
    } catch (error) {
      console.error('Save error:', error);
      toast.error('Greška pri čuvanju');
    } finally {
      setSaving(false);
    }
  };
  
  // Copy design code to clipboard
  const copyCodeToClipboard = () => {
    if (designCode) {
      const link = new URL(`/studio/bsc?code=${designCode}`, window.location.origin);
      navigator.clipboard.writeText(link.href)
        .then(() => toast.success('Link kopiran!'))
        .catch(() => toast.error('Kopirajte link ručno.'));
    }
  };

  return (
    <div className="h-[100dvh] md:h-[calc(100vh-5rem)] bg-zinc-900 flex flex-col lg:flex-row overflow-hidden">
      {/* 3D Preview - Top on mobile, right side on desktop */}
      <div className="flex-1 relative order-1 lg:order-2 min-h-0">
        <EditorModelViewer
          ref={viewerRef}
          modelPath={modelPath}
          color={productColor}
          autoRotate={false}
          interactive={false}
          dragToRotate={true}
          showShadow={false}
          className="w-full h-full"
          onExportReady={handleExportReady}
          targetRotation={targetRotation}
          decals={Object.values(graphics).filter(Boolean).map(g => ({
            texture: g!.src,
            position: g!.position,
            scale: g!.scale,
            rotation: g!.rotation,
            area: g!.area,
          }))}
          texts={Object.values(texts).filter(Boolean).map(t => ({
            id: t!.id,
            content: t!.content,
            position: t!.position,
            fontSize: t!.fontSize,
            fontFamily: t!.fontFamily,
            fontWeight: t!.fontWeight,
            fontStyle: t!.fontStyle,
            color: t!.color,
            area: t!.area,
          }))}
        />
        
        {/* Top bar with product name */}
        <div className="absolute top-4 left-4 right-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <select
              aria-label="Odaberi 3D proizvod"
              className="max-w-[45vw] rounded-full border border-white/20 bg-zinc-950 px-3 py-2 text-sm font-semibold text-white"
              value={modelPath}
              onChange={event => window.location.assign('/studio/bsc?model=' + encodeURIComponent(event.target.value))}
            >
              {Object.entries(modelNames).filter(([slug]) => isProductListed(slug)).map(([slug, label]) => {
                const path = `/bsc/${slug}/scene.gltf`;
                return <option key={slug} value={path}>{path === modelPath && dbProduct ? dbProduct.name : label}</option>;
              })}
            </select>
            <button
              onClick={() => setShowColorPicker(!showColorPicker)}
              className={`p-2 rounded transition-colors ${
                showColorPicker 
                  ? 'bg-violet-600 text-white' 
                  : 'bg-black/30 backdrop-blur-sm text-white hover:bg-black/50'
              }`}
              title="Boja proizvoda"
            >
              <Palette className="w-5 h-5" />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <Button 
              onClick={handleSave}
              disabled={saving}
              className="bg-zinc-700 hover:bg-zinc-600 text-white rounded disabled:opacity-50"
              title="Sačuvaj dizajn"
            >
              <Save className="w-4 h-4 sm:mr-2" />
              <span className="hidden sm:inline">{saving ? 'Čuvam...' : 'Sačuvaj'}</span>
            </Button>
            <Button 
              onClick={goToCheckout}
              disabled={saving}
              className="bg-[#def718] hover:bg-[#ebff64] text-black rounded disabled:opacity-50"
            >
              <ShoppingCart className="w-4 h-4 mr-2" />
              <span className="hidden sm:inline">{saving ? 'Čekajte...' : (isEditMode || editItemId) ? 'Ažuriraj' : 'Naruči'}</span>
            </Button>
          </div>
        </div>

        {dbProduct && <p className="absolute bottom-3 right-3 rounded-full bg-black/65 px-3 py-1.5 text-sm text-white">{dbProduct.price > 0 ? dbProduct.price.toFixed(2) + " KM" : "Cijena na upit"}</p>}

        {/* Color picker overlay */}
        {showColorPicker && (
          <div className="absolute bottom-4 left-4 right-4 lg:bottom-8 lg:left-8 lg:right-auto bg-black/80 backdrop-blur-lg rounded-2xl p-4 z-20">
            <div className="flex items-center justify-between mb-3">
              <span className="text-white font-medium">Boja proizvoda</span>
              <button 
                onClick={() => setShowColorPicker(false)}
                className="text-white/60 hover:text-white"
              >
                <Check className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {productColors.map((color) => (
                <button
                  key={color.value}
                  onClick={() => {
                    setProductColor(color.value);
                    setShowColorPicker(false);
                  }}
                  className={`w-10 h-10 rounded-full border-2 transition-all ${
                    productColor === color.value
                      ? 'border-violet-500 ring-2 ring-violet-500/50 scale-110'
                      : 'border-white/20 hover:border-white/50'
                  }`}
                  style={{ backgroundColor: color.value }}
                  title={color.name}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Position Graphics Panel - Bottom on mobile, left on desktop */}
      <div className="order-2 lg:order-1 bg-zinc-800 flex-1 lg:flex-none lg:w-[350px] flex flex-col min-h-0 max-h-[50%] lg:max-h-full lg:h-full overflow-hidden">
        {/* Print area selector - only show if model has multiple areas */}
        {(modelPrintAreas[modelPath] || modelPrintAreas['default']).length > 1 && (
          <div className="px-3 py-2 border-b border-zinc-700">
            <span className="text-zinc-400 text-xs mb-1 block">Zona za print:</span>
            <div className="flex gap-1 items-center">
              {(modelPrintAreas[modelPath] || modelPrintAreas['default']).map((area) => (
                <button
                  key={area.id}
                  onClick={() => handleAreaChange(area.id as any)}
                  className={`flex-1 py-1.5 px-2 rounded text-[11px] font-medium transition-colors ${
                    selectedArea === area.id
                      ? 'bg-violet-600 text-white'
                      : 'bg-zinc-700 text-zinc-300 hover:bg-zinc-600'
                  }`}
                >
                  <span>{area.name}</span>
                </button>
              ))}
              {(currentGraphic || currentText) && (
                <button
                  onClick={handleDeleteClick}
                  className="p-1.5 rounded bg-red-500/20 text-red-400 hover:bg-red-500/30 transition-colors flex-shrink-0"
                  title="Obriši"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Grid canvas - flexible height */}
        <div className="flex-1 p-3 min-h-0">
          {/* Mode toggle when both image and text exist */}
          {currentGraphic && currentText && (
            <div className="flex gap-1 mb-2">
              <button
                onClick={() => setPositioningMode('image')}
                className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                  positioningMode === 'image'
                    ? 'bg-violet-600 text-white'
                    : 'bg-zinc-700 text-zinc-400 hover:bg-zinc-600'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>Uređivanje slike</span>
              </button>
              <button
                onClick={() => setPositioningMode('text')}
                className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                  positioningMode === 'text'
                    ? 'bg-blue-600 text-white'
                    : 'bg-zinc-700 text-zinc-400 hover:bg-zinc-600'
                }`}
              >
                <Type className="w-3.5 h-3.5" />
                <span>Uređivanje teksta</span>
              </button>
            </div>
          )}
          
          <div
            ref={gridRef}
            className={`relative w-full ${currentGraphic && currentText ? 'h-[calc(100%-2.5rem)]' : 'h-full'} bg-zinc-700/50 rounded-xl overflow-hidden cursor-crosshair select-none`}
            style={{
              backgroundImage: `
                linear-gradient(rgba(255,255,255,0.05) 1px, transparent 1px),
                linear-gradient(90deg, rgba(255,255,255,0.05) 1px, transparent 1px)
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
            {/* Image position indicator (crosshair) on grid */}
            {currentGraphic && (
              <div
                className={`absolute pointer-events-none transition-opacity ${positioningMode === 'image' ? 'opacity-100' : 'opacity-40'}`}
                style={{
                  left: `${currentGraphic.position.x}%`,
                  top: `${currentGraphic.position.y}%`,
                  transform: 'translate(-50%, -50%)',
                }}
              >
                {/* Crosshair indicator */}
                <div className="relative w-8 h-8">
                  <div className="absolute left-1/2 top-0 bottom-0 w-0.5 bg-violet-500 -translate-x-1/2" />
                  <div className="absolute top-1/2 left-0 right-0 h-0.5 bg-violet-500 -translate-y-1/2" />
                  <div className="absolute left-1/2 top-1/2 w-3 h-3 border-2 border-violet-500 rounded-full -translate-x-1/2 -translate-y-1/2 bg-violet-500/30" />
                </div>
              </div>
            )}
            
            {/* Text position indicator on grid */}
            {currentText && (
              <div
                className={`absolute pointer-events-none transition-opacity ${positioningMode === 'text' ? 'opacity-100' : 'opacity-40'}`}
                style={{
                  left: `${currentText.position.x}%`,
                  top: `${currentText.position.y}%`,
                  transform: 'translate(-50%, -50%)',
                }}
              >
                {/* Text indicator - "T" icon */}
                <div className="relative w-8 h-8">
                  <div className="absolute left-1/2 top-0 bottom-0 w-0.5 bg-blue-500 -translate-x-1/2" />
                  <div className="absolute top-1/2 left-0 right-0 h-0.5 bg-blue-500 -translate-y-1/2" />
                  <div className="absolute left-1/2 top-1/2 w-5 h-5 border-2 border-blue-500 rounded -translate-x-1/2 -translate-y-1/2 bg-blue-500/30 flex items-center justify-center">
                    <span className="text-[10px] font-bold text-blue-200">T</span>
                  </div>
                </div>
              </div>
            )}

            {/* Empty state */}
            {!currentGraphic && !currentText && (
              <div className="absolute inset-0 flex items-center justify-center">
                <p className="text-zinc-500 text-xs text-center px-4">
                  Dodaj sliku ili tekst da započneš dizajniranje
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Controls - always visible */}
        <div className="p-3 space-y-3 border-t border-zinc-700">
          {/* Add Photo and Text buttons */}
          <div className="flex gap-2 min-w-0">
            {requiresSizeSelection && (
              <select
                value={selectedSize}
                onChange={(e) => setSelectedSize(e.target.value)}
                title="Veličina (obavezno)"
                className="w-full min-w-0 shrink basis-0 flex-1 py-2.5 pl-3 pr-10 bg-zinc-700 border border-zinc-600 rounded text-white text-sm appearance-none cursor-pointer focus:outline-none focus:border-violet-500 focus:ring-1 focus:ring-violet-500/30"
                style={{
                  backgroundImage: SIZE_SELECT_CHEVRON_BG,
                  backgroundRepeat: 'no-repeat',
                  backgroundPosition: 'right 0.65rem center',
                  backgroundSize: '1rem 1rem',
                }}
              >
                <option value="">Veličina*</option>
                {GARMENT_SIZE_OPTIONS.map((size) => (
                  <option key={size} value={size}>{size}</option>
                ))}
              </select>
            )}
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="min-w-0 shrink basis-0 flex-1 py-2.5 px-2 sm:px-3 bg-[#def718] hover:bg-[#ebff64] text-black rounded font-medium flex items-center justify-center gap-1.5 transition-colors text-sm disabled:opacity-50 disabled:cursor-not-allowed"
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
            {/* Add Text button - only show for front/back areas */}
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
                className="min-w-0 shrink basis-0 flex-1 py-2.5 px-2 sm:px-3 bg-zinc-600 hover:bg-zinc-500 text-white rounded font-medium flex items-center justify-center gap-1.5 transition-colors text-sm"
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

          {/* Scale slider - always show but disabled when no graphic */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-zinc-400">Veličina</span>
              <span className="text-xs font-mono text-white">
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
                className="p-2 rounded-lg bg-zinc-700 text-white hover:bg-zinc-600 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Minus className="w-4 h-4" />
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
                className="flex-1 h-2 bg-zinc-600 rounded-full cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:bg-violet-500 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:cursor-pointer [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:bg-violet-500 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:cursor-pointer"
              />
              <button
                onClick={increaseScale}
                disabled={
                  (positioningMode === 'image' && !currentGraphic) ||
                  (positioningMode === 'text' && !currentText)
                }
                className="p-2 rounded-lg bg-zinc-700 text-white hover:bg-zinc-600 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
      
      {/* Design Code Modal */}
      {showCodeModal && designCode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-zinc-800 rounded-2xl p-6 max-w-md w-full mx-4 border border-zinc-700"
          >
            <div className="text-center">
              <div className="w-16 h-16 bg-green-500/20 rounded-full flex items-center justify-center mx-auto mb-4">
                <Check className="w-8 h-8 text-green-400" />
              </div>
              <h3 className="text-xl font-bold text-white mb-2">Dizajn sačuvan!</h3>
              <p className="text-zinc-400 mb-6">
                Sačuvajte link da nastavite uređivanje dizajna kasnije.
              </p>
              
              <div className="bg-zinc-900 rounded-xl p-4 mb-6">
                <div className="flex items-center justify-between gap-4">
                  <a className="min-w-0 break-all text-left text-sm text-violet-300 underline" href={`/studio/bsc?code=${designCode}`}>
                    Otvori sačuvani dizajn
                  </a>
                  <button
                    onClick={copyCodeToClipboard}
                    className="p-2 rounded-lg bg-zinc-700 hover:bg-zinc-600 text-white transition-colors"
                    title="Kopiraj link"
                  >
                    <Copy className="w-5 h-5" />
                  </button>
                </div>
              </div>
              
              <p className="text-sm text-zinc-500 mb-6">
                Link vrijedi 30 dana.
              </p>
              
              <div className="flex gap-3">
                <Button
                  onClick={() => setShowCodeModal(false)}
                  className="flex-1 bg-zinc-700 hover:bg-zinc-600 text-white"
                >
                  Nastavi uređivanje
                </Button>
                <Button
                  onClick={() => {
                    setShowCodeModal(false);
                    goToCheckout();
                  }}
                  className="flex-1 bg-[#def718] hover:bg-[#ebff64] text-black"
                >
                  {(isEditMode || editItemId) ? 'Ažuriraj' : 'Naruči'}
                </Button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
      
      {/* Delete Menu Modal */}
      <AnimatePresence>
        {showDeleteMenu && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
            onClick={() => setShowDeleteMenu(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="bg-zinc-800 rounded-2xl p-6 max-w-sm w-full mx-4 border border-zinc-700"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="text-center">
                <div className="w-16 h-16 bg-red-500/20 rounded-full flex items-center justify-center mx-auto mb-4">
                  <Trash2 className="w-8 h-8 text-red-400" />
                </div>
                <h3 className="text-xl font-bold text-white mb-2">Šta želite obrisati?</h3>
                <p className="text-zinc-400 mb-6">
                  Izaberite šta želite ukloniti sa ove strane
                </p>
                
                <div className="flex flex-col gap-3">
                  {currentGraphic && (
                    <button
                      onClick={deleteGraphic}
                      className="w-full py-3 px-4 bg-red-500/20 hover:bg-red-500/30 text-red-400 rounded-xl font-medium flex items-center justify-center gap-2 transition-colors"
                    >
                      <ImageIcon className="w-5 h-5" />
                      Obriši sliku
                    </button>
                  )}
                  {currentText && (
                    <button
                      onClick={deleteText}
                      className="w-full py-3 px-4 bg-red-500/20 hover:bg-red-500/30 text-red-400 rounded-xl font-medium flex items-center justify-center gap-2 transition-colors"
                    >
                      <Type className="w-5 h-5" />
                      Obriši tekst
                    </button>
                  )}
                  <button
                    onClick={() => setShowDeleteMenu(false)}
                    className="w-full py-3 px-4 bg-zinc-700 hover:bg-zinc-600 text-white rounded-xl font-medium transition-colors"
                  >
                    Odustani
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      
      {/* Text Editor Modal */}
      <AnimatePresence>
        {showTextEditor && editingText && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm"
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
                className="bg-zinc-800 rounded-t-2xl sm:rounded-2xl p-4 sm:p-6 w-full sm:max-w-md sm:mx-4 border-t sm:border border-zinc-700 overflow-y-auto modal-scroll-content"
                style={{
                  maxHeight: `${viewportHeight - 16}px`,
                }}
                onClick={(e) => e.stopPropagation()}
              >
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-bold text-white">Uredi tekst</h3>
                <button
                  onClick={() => setShowTextEditor(false)}
                  className="p-2 text-zinc-400 hover:text-white hover:bg-zinc-700 rounded-lg transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              
              {/* Text input */}
              <div className="mb-3">
                <textarea
                  value={editingText.content}
                  onChange={(e) => updateText({ content: e.target.value })}
                  className="w-full px-3 py-2 bg-zinc-900 border border-zinc-700 rounded-lg text-white text-sm placeholder-zinc-500 focus:outline-none focus:border-violet-500 resize-none overflow-hidden"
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
                  className="flex-1 min-w-0 px-2 pr-8 py-2 bg-zinc-900 border border-zinc-700 rounded-lg text-white text-sm focus:outline-none focus:border-violet-500"
                >
                  {fontFamilies.map((font) => (
                    <option key={font.value} value={font.value}>{font.name}</option>
                  ))}
                </select>
                <button
                  onClick={() => updateText({ fontWeight: editingText.fontWeight === 'bold' ? 'normal' : 'bold' })}
                  className={`p-2.5 rounded-lg transition-colors flex-shrink-0 ${
                    editingText.fontWeight === 'bold'
                      ? 'bg-violet-600 text-white'
                      : 'bg-zinc-700 text-zinc-300 hover:bg-zinc-600'
                  }`}
                  title="Bold"
                >
                  <Bold className="w-5 h-5" />
                </button>
                <button
                  onClick={() => updateText({ fontStyle: editingText.fontStyle === 'italic' ? 'normal' : 'italic' })}
                  className={`p-2.5 rounded-lg transition-colors flex-shrink-0 ${
                    editingText.fontStyle === 'italic'
                      ? 'bg-violet-600 text-white'
                      : 'bg-zinc-700 text-zinc-300 hover:bg-zinc-600'
                  }`}
                  title="Italic"
                >
                  <Italic className="w-5 h-5" />
                </button>
                <button
                  onClick={() => setShowTextColorPicker(prev => !prev)}
                  className={`p-2.5 rounded-lg transition-colors flex-shrink-0 relative ${
                    showTextColorPicker
                      ? 'bg-violet-600 text-white'
                      : 'bg-zinc-700 text-zinc-300 hover:bg-zinc-600'
                  }`}
                  title="Boja teksta"
                >
                  <Palette className="w-5 h-5" />
                  <span
                    className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-zinc-800"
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
                    <div className="grid grid-cols-6 gap-1.5 p-2 bg-zinc-900 rounded-lg border border-zinc-700">
                      {textColors.map((color) => (
                        <button
                          key={color.value}
                          onClick={() => {
                            updateText({ color: color.value });
                            setShowTextColorPicker(false);
                          }}
                          className={`w-full aspect-square rounded-lg border-2 transition-all ${
                            editingText.color === color.value
                              ? 'border-violet-500 ring-1 ring-violet-500/50 scale-110'
                              : 'border-zinc-600 hover:border-zinc-500'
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
                <label className="text-xs text-zinc-400 block mb-1">Veličina: {editingText.fontSize}pt</label>
                <input
                  type="range"
                  min="8"
                  max="72"
                  step="2"
                  value={editingText.fontSize}
                  onChange={(e) => updateText({ fontSize: parseInt(e.target.value) })}
                  className="w-full h-1.5 bg-zinc-600 rounded-full cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:bg-violet-500 [&::-webkit-slider-thumb]:rounded-full"
                />
              </div>
              
              {/* Preview */}
              <div 
                className={`mb-4 p-4 rounded-xl border ${
                  editingText.color === '#000000' 
                    ? 'bg-white border-zinc-300' 
                    : 'bg-zinc-900 border-zinc-700'
                }`}
              >
                <p className={`text-xs mb-2 ${editingText.color === '#000000' ? 'text-zinc-600' : 'text-zinc-500'}`}>Pregled:</p>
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
                className="w-full py-3 px-4 bg-[#def718] hover:bg-[#ebff64] text-black rounded-xl font-medium transition-colors"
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
