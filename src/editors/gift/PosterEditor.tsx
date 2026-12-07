'use client';

import { useEditorExit, usePendingFormChanges } from '@/lib/editor-exit'
import React, { useState, useRef, useCallback, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { motion, AnimatePresence, useDragControls } from 'framer-motion';
import {
  Save,
  ShoppingCart,
  Image as ImageIcon,
  Type,
  Trash2,
  Layers,
  Check,
  Copy,
  X,
  Bold,
  Italic,
  ChevronDown,
  ChevronUp,
  Undo2,
  Redo2,
  RectangleVertical,
  RectangleHorizontal,
  GripVertical,
  Palette,
} from 'lucide-react';
import { Button } from '@/editors/gift/Button';
import type { GiftProduct } from './catalog';
import { addCartItem, getCartItem, updateCartItem } from '@/lib/cart';
import { cloudDrafts, draftLink, readDraft, readImage, saveDraft } from './draft';
import './gift.css';
import toast from 'react-hot-toast';
import type { CanvasElement, PosterCanvasHandle } from '@/editors/gift/PosterCanvas';

// Dynamically import PosterCanvas (SSR disabled — uses Konva which needs DOM)
const PosterCanvas = dynamic(
  () => import('@/editors/gift/PosterCanvas'),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-full flex items-center justify-center bg-gray-900">
        <div className="animate-pulse text-4xl">🖼️</div>
      </div>
    ),
  }
);

const ORIENTATION_LABELS: Record<string, string> = {
  vertical: 'Vertikalni',
  horizontal: 'Horizontalni',
};

// Standard paper format sizes (width x height in mm, portrait orientation)
const PAPER_FORMATS = [
  { id: 'A0', name: 'A0', width: 841, height: 1189, group: 'A' },
  { id: 'A1', name: 'A1', width: 594, height: 841, group: 'A' },
  { id: 'A2', name: 'A2', width: 420, height: 594, group: 'A' },
  { id: 'A3', name: 'A3', width: 297, height: 420, group: 'A' },
  { id: 'A4', name: 'A4', width: 210, height: 297, group: 'A' },
  { id: 'A5', name: 'A5', width: 148, height: 210, group: 'A' },
  { id: 'A6', name: 'A6', width: 105, height: 148, group: 'A' },
  { id: 'A7', name: 'A7', width: 74, height: 105, group: 'A' },
  { id: 'B0', name: 'B0', width: 1000, height: 1414, group: 'B' },
  { id: 'B1', name: 'B1', width: 707, height: 1000, group: 'B' },
  { id: 'B2', name: 'B2', width: 500, height: 707, group: 'B' },
  { id: 'B3', name: 'B3', width: 353, height: 500, group: 'B' },
  { id: 'B4', name: 'B4', width: 250, height: 353, group: 'B' },
  { id: 'B5', name: 'B5', width: 176, height: 250, group: 'B' },
  { id: 'B6', name: 'B6', width: 125, height: 176, group: 'B' },
  { id: 'B7', name: 'B7', width: 88, height: 125, group: 'B' },
];

// Format dimensions for display (use mm for <=999mm, cm for <=9999mm, m for larger)
function formatDimension(mm: number): string {
  if (mm >= 1000) return `${(mm / 1000).toFixed(1).replace('.0', '')} m`;
  if (mm >= 100) return `${(mm / 10).toFixed(1).replace('.0', '')} cm`;
  return `${mm} mm`;
}

function getFormatDimensions(formatId: string, orient: 'vertical' | 'horizontal'): string {
  const f = PAPER_FORMATS.find(p => p.id === formatId);
  if (!f) return '';
  const w = orient === 'vertical' ? f.width : f.height;
  const h = orient === 'vertical' ? f.height : f.width;
  return `${formatDimension(w)} × ${formatDimension(h)}`;
}

const COLOR_OPTIONS = [
  { name: 'Crna', value: '#000000' },
  { name: 'Bijela', value: '#ffffff' },
  { name: 'Crvena', value: '#ef4444' },
  { name: 'Plava', value: '#3b82f6' },
  { name: 'Zelena', value: '#10b981' },
  { name: 'Žuta', value: '#f59e0b' },
  { name: 'Ljubičasta', value: '#8b5cf6' },
  { name: 'Roza', value: '#ec4899' },
];

const FONT_OPTIONS = [
  { name: 'Arial', value: 'Arial' },
  { name: 'Times New Roman', value: 'Times New Roman' },
  { name: 'Georgia', value: 'Georgia' },
  { name: 'Verdana', value: 'Verdana' },
  { name: 'Courier New', value: 'Courier New' },
];

export default function PosterEditor({ product }: { product: GiftProduct }) {
  const router = useRouter();



  // --- State ---
  const [cartId, setCartId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [orientation, setOrientation] = useState<'vertical' | 'horizontal'>('vertical');
  const [paperSize, setPaperSize] = useState('A4');
  const [showSizeDropdown, setShowSizeDropdown] = useState(false);
  const sizeDragControls = useDragControls();
  const [elements, setElements] = useState<CanvasElement[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showTextModal, setShowTextModal] = useState(false);
  const [history, setHistory] = useState<CanvasElement[][]>([[]]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [designCode, setDesignCode] = useState<string | null>(null);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [showLayersModal, setShowLayersModal] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [showTextColorPicker, setShowTextColorPicker] = useState(false);
  const [viewportHeight, setViewportHeight] = useState(typeof window !== 'undefined' ? window.innerHeight : 800);

  // Track iOS / mobile keyboard via visualViewport
  const anyInputModalOpen = showTextModal;
  useEffect(() => {
    if (!anyInputModalOpen) { setKeyboardHeight(0); return; }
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
    return () => { vv.removeEventListener('resize', onResize); vv.removeEventListener('scroll', onResize); };
  }, [anyInputModalOpen]);

  // Prevent iOS Safari body scroll when modal with input is open
  useEffect(() => {
    if (!anyInputModalOpen) return;
    // Lock body scroll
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
  }, [anyInputModalOpen]);

  // Auto-scroll focused input into view on iOS Safari
  useEffect(() => {
    if (!anyInputModalOpen) return;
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
  }, [anyInputModalOpen]);

  // --- Refs ---
  const layersListRef = useRef<HTMLDivElement>(null);
  const [textForm, setTextForm] = useState({
    content: '',
    fontSize: 32,
    fontFamily: 'Arial',
    fontWeight: 'normal' as string,
    fontStyle: 'normal' as string,
    color: '#000000',
  });
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const canvasRef = useRef<PosterCanvasHandle>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // --- History helpers ---



  const pushHistory = useCallback(
    (newElements: CanvasElement[]) => {
      setHistory((prev) => {
        const trimmed = prev.slice(0, historyIndex + 1);
        trimmed.push(newElements);
        return trimmed;
      });
      setHistoryIndex((i) => i + 1);
    },
    [historyIndex]
  );

  const undo = useCallback(() => {
    if (historyIndex > 0) {
      const newIndex = historyIndex - 1;
      setHistoryIndex(newIndex);
      setElements(history[newIndex]);
      setSelectedId(null);
    }
  }, [historyIndex, history]);

  const redo = useCallback(() => {
    if (historyIndex < history.length - 1) {
      const newIndex = historyIndex + 1;
      setHistoryIndex(newIndex);
      setElements(history[newIndex]);
      setSelectedId(null);
    }
  }, [historyIndex, history]);

  const handleImageUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = '';
    if (!file.type.startsWith('image/')) { toast.error('Odaberite sliku.'); return; }
    setIsUploading(true);
    try {
      const src = await readImage(file);
      const image: CanvasElement = { id: crypto.randomUUID(), type: 'image', src, x: 0, y: 0,
        width: 100, height: 100, rotation: 0, autoFit: true };
      const updated = [...elements, image];
      setElements(updated);
      pushHistory(updated);
      setSelectedId(image.id);
    } catch { toast.error('Slika nije učitana.'); }
    finally { setIsUploading(false); }
  };

  // --- Text modal open ---
  const openTextModal = useCallback(
    (id?: string) => {
      if (id) {
        const el = elements.find((e) => e.id === id);
        if (el && el.type === 'text') {
          setEditingTextId(id);
          const isBold = el.fontStyle?.includes('bold');
          const isItalic = el.fontStyle?.includes('italic');
          setTextForm({
            content: el.text || '',
            fontSize: el.fontSize || 32,
            fontFamily: el.fontFamily || 'Arial',
            fontWeight: isBold ? 'bold' : 'normal',
            fontStyle: isItalic ? 'italic' : 'normal',
            color: el.fill || '#000000',
          });
        }
      } else {
        setEditingTextId(null);
        setTextForm({
          content: '',
          fontSize: 32,
          fontFamily: 'Arial',
          fontWeight: 'normal',
          fontStyle: 'normal',
          color: '#000000',
        });
      }
      setShowTextModal(true);
    },
    [elements]
  );

  // --- Add / update text ---
  const handleTextSubmit = useCallback(() => {
    if (!textForm.content.trim()) {
      toast.error('Unesite tekst.');
      return;
    }

    let fontStyleValue = 'normal';
    if (textForm.fontWeight === 'bold' && textForm.fontStyle === 'italic') {
      fontStyleValue = 'bold italic';
    } else if (textForm.fontWeight === 'bold') {
      fontStyleValue = 'bold';
    } else if (textForm.fontStyle === 'italic') {
      fontStyleValue = 'italic';
    }

    if (editingTextId) {
      // Update existing
      const updated = elements.map((el) =>
        el.id === editingTextId
          ? {
              ...el,
              text: textForm.content,
              fontSize: textForm.fontSize,
              fontFamily: textForm.fontFamily,
              fontStyle: fontStyleValue,
              fill: textForm.color,
            }
          : el
      );
      setElements(updated);
      pushHistory(updated);
    } else {
      // Add new
      const newEl: CanvasElement = {
        id: `txt_${Date.now()}`,
        type: 'text',
        x: 30,
        y: 30,
        width: 250,
        height: textForm.fontSize + 10,
        rotation: 0,
        text: textForm.content,
        fontSize: textForm.fontSize,
        fontFamily: textForm.fontFamily,
        fontStyle: fontStyleValue,
        fill: textForm.color,
      };
      const newElements = [...elements, newEl];
      setElements(newElements);
      pushHistory(newElements);
      setSelectedId(newEl.id);
    }

    setShowTextModal(false);
    toast.success(editingTextId ? 'Tekst ažuriran!' : 'Tekst dodan!');
  }, [textForm, editingTextId, elements, pushHistory]);

  // --- Delete selected element ---
  const deleteSelected = useCallback(() => {
    if (!selectedId) return;
    const filtered = elements.filter((e) => e.id !== selectedId);
    setElements(filtered);
    pushHistory(filtered);
    setSelectedId(null);
    toast.success('Element obrisan');
  }, [selectedId, elements, pushHistory]);

  // --- Canvas elements change handler (from PosterCanvas) ---
  const handleElementsChange = useCallback(
    (newElements: CanvasElement[], push = false) => {
      setElements(newElements);
      if (push) pushHistory(newElements);
    },
    [pushHistory]
  );

  // --- Reorder layer ---
  const moveLayer = useCallback(
    (id: string, direction: 'up' | 'down') => {
      const idx = elements.findIndex((e) => e.id === id);
      if (idx === -1) return;
      const targetIdx = direction === 'up' ? idx + 1 : idx - 1;
      if (targetIdx < 0 || targetIdx >= elements.length) return;
      const copy = [...elements];
      [copy[idx], copy[targetIdx]] = [copy[targetIdx], copy[idx]];
      setElements(copy);
      pushHistory(copy);
    },
    [elements, pushHistory]
  );

  // --- Drag-and-drop reorder in layers panel ---
  const handleDragEnd = useCallback(() => {
    if (dragIndex === null || dropIndex === null || dragIndex === dropIndex) {
      setDragIndex(null);
      setDropIndex(null);
      return;
    }
    const reversed = [...elements].reverse();
    const [moved] = reversed.splice(dragIndex, 1);
    reversed.splice(dropIndex, 0, moved);
    const reordered = [...reversed].reverse();
    setElements(reordered);
    pushHistory(reordered);
    setDragIndex(null);
    setDropIndex(null);
  }, [dragIndex, dropIndex, elements, pushHistory]);

  const pendingText = usePendingFormChanges(showTextModal, textForm);
  const { acceptLoadedDesign, acceptSavedDesign } = useEditorExit([elements, orientation, paperSize, quantity, pendingText]);
  const designData = { product: product.slug, elements, orientation, paperSize, logicalWidth: 420 };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const id = params.get('cartId');
    if (!code && !id) return;
    let active = true;
    const lookup = code ? readDraft<typeof designData>('poster', code) : getCartItem(id!).then(row => {
      if (row?.editor !== 'poster') return undefined;
      if (active) { setCartId(id); setQuantity(row.quantity); }
      return row.design as typeof designData;
    });
    lookup.then(draft => {
      if (!active) return;
      if (!draft) { toast.error('Dizajn nije pronađen.'); return; }
      acceptLoadedDesign();
      setElements(draft.elements);
      setOrientation(draft.orientation);
      setPaperSize(draft.paperSize);
      setHistory([draft.elements]);
      setHistoryIndex(0);
      setDesignCode(code);
    }).catch(() => { if (active) toast.error('Greška pri učitavanju dizajna.'); });
    return () => { active = false; };
  }, []);

  const handleAddToCart = async () => {
    if (!elements.length) { toast.error('Dodajte sliku ili tekst na poster.'); return; }
    setIsSaving(true);
    try {
      const item = {
        title: product.name + ' ' + paperSize, editor: 'poster', quantity, editHref: '/studio/poster',
        unitPrice: product.base_price, design: designData, preview: canvasRef.current?.exportImage() || undefined,
      };
      if (cartId) await updateCartItem(cartId, item);
      else await addCartItem(item);
      router.push('/korpa');
    } catch { toast.error('Greška pri dodavanju u korpu.'); }
    finally { setIsSaving(false); }
  };

  const handleSaveDesign = async () => {
    if (!elements.length) { toast.error('Dodajte sliku ili tekst na poster.'); return; }
    setIsSaving(true);
    try {
      setDesignCode(await saveDraft('poster', designData, designCode));
      acceptSavedDesign();
      setShowSaveModal(true);
    } catch { toast.error('Dizajn se nije mogao sačuvati. Pokušajte ponovo.'); }
    finally { setIsSaving(false); }
  };

  const handleCopyCode = async () => {
    if (!designCode) return
    try { await navigator.clipboard.writeText(draftLink(designCode)); toast.success('Link kopiran.'); }
    catch { toast.error('Kopirajte adresu stranice iz preglednika.'); }
  };

  // --- Keyboard shortcuts ---
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        deleteSelected();
      }
      if (e.key === 'Escape') {
        setSelectedId(null);
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          redo();
        } else {
          undo();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [deleteSelected, undo, redo]);

  // --- Select handler ---
  const handleSelect = useCallback((id: string | null) => {
    setSelectedId(id);
  }, []);

  // --- Derived ---
  const selectedElement = elements.find((e) => e.id === selectedId);
  const isSelectedText = selectedElement?.type === 'text';

  // ========= JSX =========
  return (
    <div className="gift-studio h-[100dvh] flex flex-col lg:flex-row overflow-hidden">
      {/* ===== CANVAS AREA ===== */}
      <div className="flex-1 relative order-1 min-h-0 flex flex-col">
        {/* Spacer for the top toolbar so the canvas container below doesn't include it */}
        <div className="h-14 flex-shrink-0" />
        {/* Canvas with background — responsive: 9:16 on mobile, 16:9 on desktop */}
        <div
          className={`w-full flex-1 min-h-0 bg-gray-900 bg-no-repeat bg-center bg-contain bg-[image:url(/gift/poster/PosterBG-9-16-ratio.png)] md:bg-[image:url(/gift/poster/PosterBG-16-9-ratio.png)]`}
        >
          <PosterCanvas
            canvasRef={canvasRef}
            orientation={orientation}
            paperRatio={(() => { const format = PAPER_FORMATS.find(f => f.id === paperSize)!; return format.width / format.height })()}
            elements={elements}
            selectedId={selectedId}
            onSelect={handleSelect}
            onElementsChange={handleElementsChange}
            sizeLabel={`${getFormatDimensions(paperSize, orientation)}`}
          />
        </div>

        {/* ── Desktop toolbar (hidden on mobile) ── */}
        <div className="hidden lg:flex absolute top-3 left-3 right-3 items-center justify-between pointer-events-none z-10">
          <div className="flex items-center gap-2 pointer-events-auto">
            <h1 className="text-white font-semibold bg-black/30 backdrop-blur-sm px-3 py-1.5 rounded-full text-sm">
              Poster
            </h1>
          </div>
          <div className="flex items-center gap-1.5 pointer-events-auto">
            <button
              onClick={undo}
              disabled={historyIndex <= 0}
              className="p-2 bg-black/20 backdrop-blur-sm text-white/70 hover:text-white hover:bg-black/40 rounded-lg transition-all disabled:opacity-25"
              title="Poništi"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              onClick={redo}
              disabled={historyIndex >= history.length - 1}
              className="p-2 bg-black/20 backdrop-blur-sm text-white/70 hover:text-white hover:bg-black/40 rounded-lg transition-all disabled:opacity-25"
              title="Ponovi"
            >
              <Redo2 className="w-4 h-4" />
            </button>

            <div className="w-px h-5 bg-white/15 mx-0.5" />

            <button
              onClick={handleSaveDesign}
              disabled={isSaving || isUploading}
              className="flex items-center gap-2 px-3 py-2 bg-black/20 backdrop-blur-sm text-white/70 hover:text-white hover:bg-black/40 rounded-lg transition-all disabled:opacity-50"
              title="Sačuvaj dizajn" aria-label="Sačuvaj dizajn"
            >
              <Save className={`w-4 h-4 ${isSaving ? 'animate-pulse' : ''}`} />
              <span className="text-sm font-medium">{isSaving ? 'Čuvam...' : 'Sačuvaj'}</span>
            </button>
            <button
              onClick={handleAddToCart}
              disabled={isSaving || isUploading}
              className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-lg transition-all disabled:opacity-50 shadow-lg shadow-purple-600/25"
            >
              <ShoppingCart className={`w-4 h-4 ${isSaving ? 'animate-pulse' : ''}`} />
              <span className="text-sm font-semibold">Dodaj u korpu</span>
            </button>
          </div>
        </div>

        {/* ── Mobile toolbar (hidden on desktop) ── */}
        <div className="lg:hidden absolute top-0 left-0 right-0 z-10 bg-black border-b border-white/10">
          <div className="flex items-center justify-between px-2.5 py-2">
            {/* Left: Title */}
            <h1 className="text-white font-semibold text-sm px-3 py-1.5 bg-white/[0.08] rounded-lg tracking-wide">
              Poster
            </h1>

            {/* Right: Actions */}
            <div className="flex items-center gap-1.5">
              <button
                onClick={undo}
                disabled={historyIndex <= 0}
                className="p-2.5 text-gray-400 hover:text-white hover:bg-white/10 rounded-lg transition-all disabled:opacity-25 disabled:hover:bg-transparent"
              >
                <Undo2 className="w-5 h-5" />
              </button>
              <button
                onClick={redo}
                disabled={historyIndex >= history.length - 1}
                className="p-2.5 text-gray-400 hover:text-white hover:bg-white/10 rounded-lg transition-all disabled:opacity-25 disabled:hover:bg-transparent"
              >
                <Redo2 className="w-5 h-5" />
              </button>

              {/* Separator */}
              <div className="w-px h-6 bg-white/10 mx-0.5" />

              <button
                onClick={handleSaveDesign}
                disabled={isSaving || isUploading}
                className="p-2.5 text-gray-400 hover:text-white hover:bg-white/10 rounded-lg transition-all disabled:opacity-50"
                title="Sačuvaj"
              >
                <Save className={`w-5 h-5 ${isSaving ? 'animate-pulse' : ''}`} />
              </button>
              <button
                onClick={handleAddToCart}
                disabled={isSaving || isUploading}
                className="ml-0.5 flex items-center gap-1.5 px-3.5 py-2 bg-purple-600 hover:bg-purple-500 text-white text-sm font-semibold rounded-lg transition-all disabled:opacity-50 shadow-sm shadow-purple-600/30"
              >
                <ShoppingCart className={`w-4 h-4 ${isSaving ? 'animate-pulse' : ''}`} />
                <span>Korpa</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ===== LEFT SIDEBAR (elements panel) ===== */}
      <div className="order-2 lg:order-first bg-gray-900/95 backdrop-blur-md flex-shrink-0 lg:w-[280px] flex flex-col min-h-0 max-h-[40%] lg:max-h-full lg:h-full overflow-hidden lg:border-r border-t lg:border-t-0 border-white/5">

          <>
            {/* Orientation selector */}
            <div className="px-4 pt-4 pb-3">
              <span className="text-[10px] uppercase tracking-widest text-gray-500 font-semibold mb-2 block">Orijentacija</span>
              <div className="flex gap-1 p-1 bg-gray-800/80 rounded-xl border border-gray-700/50">
                {(['vertical', 'horizontal'] as const).map((o) => (
                  <button
                    key={o}
                    onClick={() => setOrientation(o)}
                    className={`flex-1 flex items-center justify-center gap-2 py-2 px-2 rounded-lg text-xs font-semibold transition-all duration-200 ${
                      orientation === o
                        ? 'bg-purple-600 text-white shadow-lg shadow-purple-600/25'
                        : 'text-gray-400 hover:text-gray-200'
                    }`}
                  >
                    {o === 'vertical' && <RectangleVertical className="w-3.5 h-3.5" />}
                    {o === 'horizontal' && <RectangleHorizontal className="w-3.5 h-3.5" />}
                    {ORIENTATION_LABELS[o]}
                  </button>
                ))}
              </div>
            </div>

            {/* Divider */}
            <div className="mx-4 h-px bg-gradient-to-r from-transparent via-gray-700 to-transparent" />

            {/* Size selector */}
            <div className="px-4 py-3">
              <span className="text-[10px] uppercase tracking-widest text-gray-500 font-semibold mb-2 block">Veličina</span>
              <div className="relative">
                <button
                  onClick={() => setShowSizeDropdown(!showSizeDropdown)}
                  className="w-full flex items-center justify-between gap-2 py-2.5 px-3.5 bg-gray-800/80 hover:bg-gray-700/80 border border-gray-700/50 hover:border-gray-600 rounded-xl transition-all duration-200 group"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-gray-200">{paperSize}</span>
                    <span className="text-xs text-gray-500">{getFormatDimensions(paperSize, orientation)}</span>
                  </div>
                  <ChevronDown className={`w-3.5 h-3.5 text-gray-500 transition-transform duration-200 ${showSizeDropdown ? 'rotate-180' : ''}`} />
                </button>
                {showSizeDropdown && (
                  <div className="hidden lg:block absolute z-50 left-0 right-0 mt-1.5 bg-gray-800/95 backdrop-blur-md border border-gray-700/50 rounded-xl shadow-2xl shadow-black/40 max-h-64 overflow-y-auto">
                    <div className="p-1.5">
                      <div className="text-[10px] text-gray-500 uppercase tracking-widest font-semibold px-2.5 py-1.5">A formati</div>
                      {PAPER_FORMATS.filter(f => f.group === 'A').map((f) => (
                        <button
                          key={f.id}
                          onClick={() => { setPaperSize(f.id); setShowSizeDropdown(false); }}
                          className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-all duration-150 ${
                            paperSize === f.id
                              ? 'bg-purple-600 text-white'
                              : 'text-gray-300 hover:bg-gray-700/80'
                          }`}
                        >
                          <span className="font-medium">{f.name}</span>
                          <span className={paperSize === f.id ? 'text-purple-200' : 'text-gray-500'}>{getFormatDimensions(f.id, orientation)}</span>
                        </button>
                      ))}
                      <div className="text-[10px] text-gray-500 uppercase tracking-widest font-semibold px-2.5 py-1.5 mt-1 border-t border-gray-700/50 pt-2">B formati</div>
                      {PAPER_FORMATS.filter(f => f.group === 'B').map((f) => (
                        <button
                          key={f.id}
                          onClick={() => { setPaperSize(f.id); setShowSizeDropdown(false); }}
                          className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-all duration-150 ${
                            paperSize === f.id
                              ? 'bg-purple-600 text-white'
                              : 'text-gray-300 hover:bg-gray-700/80'
                          }`}
                        >
                          <span className="font-medium">{f.name}</span>
                          <span className={paperSize === f.id ? 'text-purple-200' : 'text-gray-500'}>{getFormatDimensions(f.id, orientation)}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Divider */}
            <div className="mx-4 h-px bg-gradient-to-r from-transparent via-gray-700 to-transparent" />

            {/* Elements list */}
            <div className="flex-1 px-4 py-3 min-h-0 overflow-auto">
              <span className="text-[10px] uppercase tracking-widest text-gray-500 font-semibold mb-2 block">
                Elementi {elements.length > 0 && <span className="text-gray-600">({elements.length})</span>}
              </span>
              {elements.length === 0 ? (
                <div className="flex items-center justify-center py-8">
                  <p className="text-gray-600 text-xs text-center">
                    Dodaj sliku ili tekst da započneš
                  </p>
                </div>
              ) : (
                <div className="space-y-1">
                  {elements.map((el, idx) => (
                    <div
                      key={el.id}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs transition-all duration-150 text-left group ${
                        selectedId === el.id
                          ? 'bg-purple-600/15 text-purple-300 ring-1 ring-purple-500/30'
                          : 'text-gray-300 hover:bg-gray-800/80'
                      }`}
                    >
                      <button type="button" onClick={() => setSelectedId(el.id)} aria-pressed={selectedId === el.id} className="min-w-0 flex flex-1 items-center gap-2 text-left">
                      <span className={`w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 ${
                        selectedId === el.id ? 'bg-purple-600/20' : 'bg-gray-800'
                      }`}>
                        {el.type === 'image' ? (
                          <ImageIcon className="w-3.5 h-3.5" />
                        ) : (
                          <Type className="w-3.5 h-3.5" />
                        )}
                      </span>
                      <span className="truncate flex-1 font-medium">
                        {el.type === 'image' ? `Slika ${idx + 1}` : el.text || 'Tekst'}
                      </span>
                      </button>
                      {selectedId === el.id && (
                        <div className="flex gap-1 flex-shrink-0">
                          {el.type === 'text' && (
                            <button
                              onClick={(e) => { e.stopPropagation(); openTextModal(el.id); }}
                              className="p-1.5 rounded-lg bg-purple-500/20 hover:bg-purple-500/30 text-purple-300 transition-colors"
                              title="Uredi tekst"
                            >
                              <Type className="w-3 h-3" />
                            </button>
                          )}
                          <button
                            onClick={(e) => { e.stopPropagation(); deleteSelected(); }}
                            className="p-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-400 transition-colors"
                            title="Obriši"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>

        {/* Bottom action buttons */}
        <div className="p-3 pb-6 lg:pb-3 space-y-2 border-t border-white/5">
          {/* Selected element actions (poster only) */}
          {selectedId && (
            <div className="flex gap-2 mb-1">
              {isSelectedText && (
                <button
                  onClick={() => openTextModal(selectedId)}
                  className="flex-1 py-2.5 px-3 bg-gray-800 hover:bg-gray-700 border border-gray-700/50 text-white rounded-xl font-medium flex items-center justify-center gap-2 transition-all duration-200 text-xs"
                >
                  <Type className="w-3.5 h-3.5" />
                  Uredi tekst
                </button>
              )}
              <button
                onClick={deleteSelected}
                className="py-2.5 px-3 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 rounded-xl font-medium flex items-center justify-center gap-2 transition-all duration-200 text-xs"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Obriši
              </button>
            </div>
          )}

          {/* Add image / text / layers */}
          <div className="flex gap-2">
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
                className="flex-1 py-2.5 px-3 bg-purple-600 hover:bg-purple-500 text-white rounded-xl font-semibold flex items-center justify-center gap-2 transition-all duration-200 text-sm shadow-lg shadow-purple-600/20 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isUploading ? (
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

              <button
                onClick={() => openTextModal()}
                className="flex-1 py-2.5 px-3 bg-gray-800 hover:bg-gray-700 border border-gray-700/50 text-white rounded-xl font-semibold flex items-center justify-center gap-2 transition-all duration-200 text-sm"
              >
                <Type className="w-4 h-4" />
                <span>Tekst</span>
              </button>

              {elements.length > 1 && (
                <button
                  onClick={() => setShowLayersModal(true)}
                  className="py-2.5 px-3 bg-gray-800 hover:bg-gray-700 border border-gray-700/50 text-white rounded-xl font-semibold flex items-center justify-center gap-2 transition-all duration-200 text-sm"
                >
                  <Layers className="w-4 h-4" />
                  <span className="hidden sm:inline">Slojevi</span>
                </button>
              )}
            </div>


          {/* Hidden file input */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleImageUpload}
            className="hidden"
            disabled={isUploading}
          />
        </div>
      </div>

      {/* ===== SAVE DESIGN MODAL ===== */}
      {showSaveModal && designCode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-gray-800 rounded-2xl p-6 max-w-md w-full mx-4 border border-gray-700"
          >
            <div className="text-center">
              <div className="w-16 h-16 bg-green-500/20 rounded-full flex items-center justify-center mx-auto mb-4">
                <Check className="w-8 h-8 text-green-400" />
              </div>
              <h3 className="text-xl font-bold text-white mb-2">Dizajn sačuvan!</h3>
              <p className="text-gray-400 mb-6">
                {cloudDrafts ? 'Podijelite link ili ga sačuvajte za nastavak uređivanja.' : 'Sačuvajte ovaj link da nastavite uređivanje u istom pregledniku.'}
              </p>
              <div className="bg-gray-900 rounded-xl p-4 mb-6">
                <div className="flex items-center justify-between gap-4">
                  <span className="gift-draft-code">{draftLink(designCode)}
                  </span>
                  <button
                    onClick={handleCopyCode}
                    className="p-2 rounded-lg bg-gray-700 hover:bg-gray-600 text-white transition-colors"
                    title="Kopiraj link"
                  >
                    <Copy className="w-5 h-5" />
                  </button>
                </div>
              </div>
              <div className="flex gap-3">
                <Button
                  onClick={() => setShowSaveModal(false)}
                  className="flex-1 bg-gray-700 hover:bg-gray-600 text-white"
                >
                  Nastavi uređivanje
                </Button>
                <Button
                  onClick={() => {
                    setShowSaveModal(false);
                    handleAddToCart();
                  }}
                  className="flex-1 bg-purple-600 hover:bg-purple-700 text-white"
                >
                  Dodaj u korpu
                </Button>
              </div>
            </div>
          </motion.div>
        </div>
      )}

      {/* ===== TEXT MODAL ===== */}
      <AnimatePresence>
        {showTextModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm"
            style={{
              height: keyboardHeight > 0 ? `${viewportHeight}px` : '100%',
            }}
            onClick={() => setShowTextModal(false)}
          >
            <div
              className="w-full h-full flex items-end sm:items-center justify-center"
            >
              <motion.div
                initial={{ opacity: 0, y: 100 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 100 }}
                className="bg-gray-800 rounded-t-2xl sm:rounded-2xl p-4 sm:p-6 w-full sm:max-w-md sm:mx-4 border-t sm:border border-gray-700 overflow-y-auto -webkit-overflow-scrolling-touch modal-scroll-content"
                style={{
                  maxHeight: `${viewportHeight - 16}px`,
                }}
                onClick={(e) => e.stopPropagation()}
              >
              {/* Header */}
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-bold text-white">
                  {editingTextId ? 'Uredi tekst' : 'Dodaj tekst'}
                </h3>
                <button
                  onClick={() => { setShowTextModal(false); setShowTextColorPicker(false); }}
                  className="p-2 text-gray-400 hover:text-white hover:bg-gray-700 rounded-lg transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Text input */}
              <div className="mb-3">
                <textarea
                  value={textForm.content}
                  onChange={(e) => setTextForm((f) => ({ ...f, content: e.target.value }))}
                  className="w-full px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white text-sm placeholder-gray-500 focus:outline-none focus:border-purple-500 resize-none overflow-hidden"
                  placeholder="Unesite tekst..."
                  rows={1}
                  autoFocus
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
                  value={textForm.fontFamily}
                  onChange={(e) => setTextForm((f) => ({ ...f, fontFamily: e.target.value }))}
                  className="flex-1 min-w-0 px-2 pr-8 py-2 bg-gray-900 border border-gray-700 rounded-lg text-white text-sm focus:outline-none focus:border-purple-500"
                >
                  {FONT_OPTIONS.map((font) => (
                    <option key={font.value} value={font.value}>{font.name}</option>
                  ))}
                </select>
                <button
                  onClick={() => setTextForm((f) => ({ ...f, fontWeight: f.fontWeight === 'bold' ? 'normal' : 'bold' }))}
                  className={`p-2.5 rounded-lg transition-colors flex-shrink-0 ${
                    textForm.fontWeight === 'bold'
                      ? 'bg-purple-600 text-white'
                      : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
                  }`}
                  title="Bold"
                >
                  <Bold className="w-5 h-5" />
                </button>
                <button
                  onClick={() => setTextForm((f) => ({ ...f, fontStyle: f.fontStyle === 'italic' ? 'normal' : 'italic' }))}
                  className={`p-2.5 rounded-lg transition-colors flex-shrink-0 ${
                    textForm.fontStyle === 'italic'
                      ? 'bg-purple-600 text-white'
                      : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
                  }`}
                  title="Italic"
                >
                  <Italic className="w-5 h-5" />
                </button>
                <button
                  onClick={() => setShowTextColorPicker(prev => !prev)}
                  className={`p-2.5 rounded-lg transition-colors flex-shrink-0 relative ${
                    showTextColorPicker
                      ? 'bg-purple-600 text-white'
                      : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
                  }`}
                  title="Boja teksta"
                >
                  <Palette className="w-5 h-5" />
                  <span
                    className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-gray-800"
                    style={{ backgroundColor: textForm.color }}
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
                    <div className="grid grid-cols-6 gap-1.5 p-2 bg-gray-900 rounded-lg border border-gray-700">
                      {COLOR_OPTIONS.map((c) => (
                        <button
                          key={c.value}
                          onClick={() => {
                            setTextForm((f) => ({ ...f, color: c.value }));
                            setShowTextColorPicker(false);
                          }}
                          className={`w-full aspect-square rounded-lg border-2 transition-all ${
                            textForm.color === c.value
                              ? 'border-purple-500 ring-1 ring-purple-500/50 scale-110'
                              : 'border-gray-600 hover:border-gray-500'
                          }`}
                          style={{ backgroundColor: c.value }}
                          title={c.name}
                        />
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Font size */}
              <div className="mb-3">
                <label className="text-xs text-gray-400 block mb-1">Veličina: {textForm.fontSize}px</label>
                <input
                  type="range"
                  min="12"
                  max="120"
                  step="2"
                  value={textForm.fontSize}
                  onChange={(e) => setTextForm((f) => ({ ...f, fontSize: parseInt(e.target.value) }))}
                  className="w-full h-1.5 bg-gray-600 rounded-full cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:bg-purple-500 [&::-webkit-slider-thumb]:rounded-full"
                />
              </div>

              {/* Preview */}
              <div
                className={`mb-4 p-4 rounded-xl border ${
                  textForm.color === '#000000'
                    ? 'bg-white border-gray-300'
                    : 'bg-gray-900 border-gray-700'
                }`}
              >
                <p className={`text-xs mb-2 ${textForm.color === '#000000' ? 'text-gray-600' : 'text-gray-500'}`}>Pregled:</p>
                <p
                  style={{
                    fontFamily: textForm.fontFamily,
                    fontSize: `${Math.min(textForm.fontSize, 32)}px`,
                    fontWeight: textForm.fontWeight,
                    fontStyle: textForm.fontStyle,
                    color: textForm.color,
                    whiteSpace: 'pre-wrap',
                  }}
                  className="break-words"
                >
                  {textForm.content || 'Vaš tekst'}
                </p>
              </div>

              {/* Submit */}
              <button
                onClick={handleTextSubmit}
                disabled={!textForm.content.trim()}
                className="w-full py-3 px-4 bg-purple-600 hover:bg-purple-700 disabled:opacity-40 text-white rounded-xl font-medium transition-colors"
              >
                {editingTextId ? 'Ažuriraj tekst' : 'Dodaj tekst'}
              </button>
            </motion.div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ===== LAYERS MODAL ===== */}
      <AnimatePresence>
        {showLayersModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm"
            onClick={() => {
              setShowLayersModal(false);
              setDragIndex(null);
              setDropIndex(null);
            }}
          >
            <motion.div
              initial={{ opacity: 0, y: 100 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 100 }}
              className="bg-gray-800 rounded-t-2xl sm:rounded-2xl p-4 sm:p-6 w-full sm:max-w-sm sm:mx-4 border-t sm:border border-gray-700"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-bold text-white">Uredi slojeve</h3>
                <button
                  onClick={() => {
                    setShowLayersModal(false);
                    setDragIndex(null);
                    setDropIndex(null);
                  }}
                  className="p-2 text-gray-400 hover:text-white hover:bg-gray-700 rounded-lg transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <p className="text-xs text-gray-500 mb-3">
                Gornji element je iznad ostalih. Povucite ili koristite strelice za promijeniti
                redoslijed.
              </p>

              {/* Layer items (reversed so top = front) */}
              <div ref={layersListRef} className="space-y-1 mb-4">
                {[...elements].reverse().map((el, idx) => {
                  const isLast = idx === elements.length - 1;
                  const isDragging = dragIndex === idx;
                  const isDropTarget = dropIndex === idx && dragIndex !== null && dragIndex !== idx;

                  return (
                    <div
                      key={el.id}
                      className={`flex items-center gap-2 px-2 py-2.5 rounded-lg transition-all ${
                        isDragging
                          ? 'opacity-50 bg-gray-700/50'
                          : isDropTarget
                          ? 'ring-2 ring-purple-500 bg-purple-500/10'
                          : selectedId === el.id
                          ? 'bg-purple-600/20 border border-purple-500/30'
                          : 'bg-gray-700/30 border border-transparent hover:bg-gray-700/50'
                      }`}
                      onClick={() => {
                        setSelectedId(el.id);
                        setShowLayersModal(false);
                      }}
                    >
                      {/* Drag handle */}
                      <div
                        className="cursor-grab active:cursor-grabbing p-1 touch-none"
                        onPointerDown={(e) => {
                          e.preventDefault();
                          setDragIndex(idx);
                          e.currentTarget.setPointerCapture(e.pointerId);
                        }}
                        onPointerMove={(e) => {
                          if (dragIndex === null || !layersListRef.current) return;
                          const rect = layersListRef.current.getBoundingClientRect();
                          const y = e.clientY - rect.top;
                          const itemHeight = rect.height / elements.length;
                          setDropIndex(
                            Math.max(0, Math.min(elements.length - 1, Math.floor(y / itemHeight)))
                          );
                        }}
                        onPointerUp={handleDragEnd}
                      >
                        <GripVertical className="w-4 h-4 text-gray-500" />
                      </div>

                      {/* Icon + label */}
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        {el.type === 'image' ? (
                          <ImageIcon className="w-4 h-4 text-purple-400 flex-shrink-0" />
                        ) : (
                          <Type className="w-4 h-4 text-blue-400 flex-shrink-0" />
                        )}
                        <span className="text-sm text-gray-300 truncate">
                          {el.type === 'image'
                            ? `Slika ${elements.filter((e) => e.type === 'image').indexOf(el) + 1}`
                            : el.text || 'Tekst'}
                        </span>
                      </div>

                      {/* Up / Down arrows */}
                      <div className="flex items-center gap-0.5 flex-shrink-0">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            moveLayer(el.id, 'up');
                          }}
                          disabled={idx === 0}
                          className="p-1 text-gray-400 hover:text-white disabled:opacity-20 rounded transition-colors"
                          title="Pomjeri gore"
                        >
                          <ChevronUp className="w-4 h-4" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            moveLayer(el.id, 'down');
                          }}
                          disabled={isLast}
                          className="p-1 text-gray-400 hover:text-white disabled:opacity-20 rounded transition-colors"
                          title="Pomjeri dolje"
                        >
                          <ChevronDown className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Done button */}
              <button
                onClick={() => {
                  setShowLayersModal(false);
                  setDragIndex(null);
                  setDropIndex(null);
                }}
                className="w-full py-3 px-4 bg-purple-600 hover:bg-purple-700 text-white rounded-xl font-medium transition-colors"
              >
                Gotovo
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ===== MOBILE SIZE PICKER MODAL ===== */}
      <AnimatePresence>
        {showSizeDropdown && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm lg:hidden"
            onClick={() => setShowSizeDropdown(false)}
          >
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              drag="y"
              dragListener={false}
              dragControls={sizeDragControls}
              dragConstraints={{ top: 0, bottom: 0 }}
              dragElastic={{ top: 0, bottom: 0.5 }}
              onDragEnd={(_e, info) => {
                if (info.offset.y > 100 || info.velocity.y > 500) {
                  setShowSizeDropdown(false);
                }
              }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-h-[75vh] bg-gray-800 rounded-t-2xl border-t border-gray-600 flex flex-col"
            >
              {/* Handle bar + Header — drag zone */}
              <div
                onPointerDown={(e) => sizeDragControls.start(e)}
                className="flex-shrink-0 cursor-grab active:cursor-grabbing"
                style={{ touchAction: 'none' }}
              >
                <div className="flex justify-center pt-3 pb-1">
                  <div className="w-10 h-1 bg-gray-600 rounded-full" />
                </div>
                <div className="flex items-center justify-between px-4 pb-3 border-b border-gray-700">
                  <h3 className="text-white font-semibold text-base">Veličina postera</h3>
                  <button
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setShowSizeDropdown(false)}
                    className="p-1.5 text-gray-400 hover:text-white rounded-lg hover:bg-gray-700"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Scrollable format list */}
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3" style={{ WebkitOverflowScrolling: 'touch' }}>
                {/* A Formats */}
                <div className="mb-4">
                  <div className="text-xs text-gray-500 uppercase tracking-wider font-semibold mb-2">A formati</div>
                  <div className="grid grid-cols-2">
                    {PAPER_FORMATS.filter(f => f.group === 'A').map((f) => (
                      <button
                        key={f.id}
                        onClick={() => { setPaperSize(f.id); setShowSizeDropdown(false); }}
                        className={`flex flex-col items-start px-3 py-2.5 m-[3px] rounded-xl text-left transition-colors ${
                          paperSize === f.id
                            ? 'bg-purple-600 text-white'
                            : 'bg-gray-700/60 text-gray-300 active:bg-gray-600'
                        }`}
                      >
                        <span className="font-bold text-sm">{f.name}</span>
                        <span className={`text-[11px] mt-0.5 ${paperSize === f.id ? 'text-purple-200' : 'text-gray-500'}`}>
                          {getFormatDimensions(f.id, orientation)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* B Formats */}
                <div>
                  <div className="text-xs text-gray-500 uppercase tracking-wider font-semibold mb-2">B formati</div>
                  <div className="grid grid-cols-2">
                    {PAPER_FORMATS.filter(f => f.group === 'B').map((f) => (
                      <button
                        key={f.id}
                        onClick={() => { setPaperSize(f.id); setShowSizeDropdown(false); }}
                        className={`flex flex-col items-start px-3 py-2.5 m-[3px] rounded-xl text-left transition-colors ${
                          paperSize === f.id
                            ? 'bg-purple-600 text-white'
                            : 'bg-gray-700/60 text-gray-300 active:bg-gray-600'
                        }`}
                      >
                        <span className="font-bold text-sm">{f.name}</span>
                        <span className={`text-[11px] mt-0.5 ${paperSize === f.id ? 'text-purple-200' : 'text-gray-500'}`}>
                          {getFormatDimensions(f.id, orientation)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

    </div>
  );
}
