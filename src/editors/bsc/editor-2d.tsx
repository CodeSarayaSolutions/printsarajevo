'use client';

import { bookmarkDesign } from '@/lib/shop-client';
import { useEditorExit, usePendingFormChanges } from '@/lib/editor-exit'
import React, { useState, useRef, useCallback, useEffect, useLayoutEffect, useMemo } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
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
  HelpCircle,
  Maximize2,
  Upload,
  RefreshCw,
  Palette,
  Info,
} from 'lucide-react';
import { Button } from '@/editors/bsc/components/ui/Button';
import { useCart } from '@/editors/bsc/context/CartContext';
import {
  buildEditorPreviewFromFile,
  buildEditorPreviewFromUrl,
  buildServerSidePreview,
  persistElementsForDesign,
} from '@/editors/bsc/lib/editorImagePreview';
import { startTusUpload, type TusUploadHandle } from '@/editors/bsc/lib/tus-upload';
import toast from 'react-hot-toast';
import type { CanvasElement, PosterCanvasHandle } from '@/editors/bsc/components/2d/PosterCanvas';
import {
  clearWallpaperSession,
  readWallpaperSessionRaw,
  writeWallpaperSessionRaw,
} from '@/editors/bsc/lib/wallpaper-session';
import {
  clampPanZoom,
  defaultWallpaperPanZoom,
  WALLPAPER_PRINT_DPI,
  WALLPAPER_REPEAT_TILE_MODEL_DPI,
  type WallpaperPanZoom,
} from '@/editors/bsc/lib/wallpaper-transform';
import {
  computeWallpaperSuitability,
  type WallpaperSuitabilityGrade,
} from '@/editors/bsc/lib/wallpaper-suitability';

function fileNameFromAssetUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const path = url.split('?')[0] ?? url;
    const seg = path.split('/').pop();
    return seg || undefined;
  } catch {
    return undefined;
  }
}

function wallpaperGradeCardClass(grade: WallpaperSuitabilityGrade): string {
  switch (grade) {
    case 'excellent':
      return 'border-teal-400/45 bg-teal-500/10 text-teal-100 shadow-sm shadow-teal-900/20';
    case 'very_good':
      return 'border-violet-400/40 bg-violet-500/10 text-violet-100 shadow-sm shadow-violet-900/15';
    case 'good':
      return 'border-blue-400/45 bg-blue-500/12 text-blue-100 shadow-sm shadow-blue-900/15';
    case 'borderline':
      return 'border-amber-500/45 bg-amber-500/10 text-amber-100';
    case 'too_weak':
      return 'border-red-500/45 bg-red-500/10 text-red-200';
  }
}

const WALLPAPER_DRAFT_VERSION = 1
const WALL_MIN_CM = 50
const WALL_MAX_CM = 1000

type WallpaperDraftV1 = {
  v: number
  wallpaperWidth: number
  wallpaperHeight: number
  wallpaperMode: 'repeat' | 'mural'
  wallpaperPanZoom: WallpaperPanZoom
  elements: CanvasElement[]
  orientation: 'vertical' | 'horizontal'
  designCode: string | null
}

// Dynamically import PosterCanvas (SSR disabled — uses Konva which needs DOM)
const PosterCanvas = dynamic(
  () => import('@/editors/bsc/components/2d/PosterCanvas'),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-full flex items-center justify-center bg-zinc-900">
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

/** Generate a small placeholder image (correct aspect ratio) to display on the canvas while uploading. */
function createUploadPlaceholder(
  sourceW: number,
  sourceH: number
): { url: string; revoke: () => void } {
  const maxDim = 600;
  const scale = maxDim / Math.max(sourceW, sourceH);
  const w = Math.max(1, Math.round(sourceW * scale));
  const h = Math.max(1, Math.round(sourceH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  // Dark gradient background
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#1e1b4b');
  grad.addColorStop(1, '#0f172a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  // Subtle border
  ctx.strokeStyle = 'rgba(139,92,246,0.3)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, w - 2, h - 2);
  // Icon + text
  const fontSize = Math.max(12, Math.round(h * 0.05));
  ctx.fillStyle = 'rgba(167,139,250,0.7)';
  ctx.font = `${fontSize}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('⏳ Učitavanje…', w / 2, h / 2 - fontSize);
  ctx.fillStyle = 'rgba(148,163,184,0.5)';
  ctx.font = `${Math.round(fontSize * 0.75)}px sans-serif`;
  ctx.fillText(`${sourceW} × ${sourceH} px`, w / 2, h / 2 + fontSize);
  const url = canvas.toDataURL('image/png');
  return { url, revoke: () => {} };
}

export default function Editor2DPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const loadDesignCode = searchParams.get('code');
  const newWallpaperSession = searchParams.get('new') === '1';
  /** Dedupes dev Strict Mode double effect + avoids re-fetch when wallpaper dims change. */
  const designLoadedFromUrlRef = useRef<string | null>(null);
  /** Revoke object URLs for downscaled editor previews (full file stays in storage). */
  const previewRevokesRef = useRef<(() => void)[]>([]);
  const productType = (searchParams.get('product') as 'poster' | 'wallpaper') || 'poster';
  const isWallpaper = productType === 'wallpaper';

  const { addItem, getItemById } = useCart();
  const editCartItemId = searchParams.get('cartId');

  // --- State ---
  const [orientation, setOrientation] = useState<'vertical' | 'horizontal'>('vertical');
  const [paperSize, setPaperSize] = useState('A4');
  const [wallpaperWidth, setWallpaperWidth] = useState(300);
  const [wallpaperHeight, setWallpaperHeight] = useState(250);
  const [widthInput, setWidthInput] = useState('300');
  const [heightInput, setHeightInput] = useState('250');
  const [wallpaperMode, setWallpaperMode] = useState<'repeat' | 'mural'>('mural');
  const [muralMaxDims, setMuralMaxDims] = useState<{ width: number; height: number } | null>(null);
  const [showDimsModal, setShowDimsModal] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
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
  const [uploadProgress, setUploadProgress] = useState(0);
  const tusAbortRef = useRef<TusUploadHandle | null>(null);
  const [showLayersModal, setShowLayersModal] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [showTextColorPicker, setShowTextColorPicker] = useState(false);
  const [viewportHeight, setViewportHeight] = useState(typeof window !== 'undefined' ? window.innerHeight : 800);
  const [wallpaperDimsConfirmed, setWallpaperDimsConfirmed] = useState(!isWallpaper);
  const [showWallpaperOnboarding, setShowWallpaperOnboarding] = useState(false);
  const [wallpaperPanZoom, setWallpaperPanZoom] = useState<WallpaperPanZoom>(() => defaultWallpaperPanZoom());
  const [onboardWidthInput, setOnboardWidthInput] = useState('300');
  const [onboardHeightInput, setOnboardHeightInput] = useState('250');

  // Track iOS / mobile keyboard via visualViewport
  const anyInputModalOpen = showTextModal || showDimsModal || showWallpaperOnboarding;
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
  const pendingText = usePendingFormChanges(showTextModal, textForm);
  const pendingDimensions = usePendingFormChanges(showWallpaperOnboarding || showDimsModal,
    showWallpaperOnboarding ? [onboardWidthInput, onboardHeightInput] : [widthInput, heightInput]);
  const initialWallpaperDraft = useRef<string | null>(null);
  const leavingWallpaper = useRef(false);
  const { acceptLoadedDesign, acceptSavedDesign } = useEditorExit(
    [elements, paperSize, orientation, wallpaperWidth, wallpaperHeight, wallpaperMode, wallpaperPanZoom, wallpaperDimsConfirmed, pendingText, pendingDimensions],
    async () => {
      if (!isWallpaper || editCartItemId || loadDesignCode) return;
      leavingWallpaper.current = true;
      try {
        if (initialWallpaperDraft.current) await writeWallpaperSessionRaw(initialWallpaperDraft.current);
        else await clearWallpaperSession();
      } catch (error) {
        leavingWallpaper.current = false;
        throw error;
      }
    }
  );

  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const canvasRef = useRef<PosterCanvasHandle>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      previewRevokesRef.current.forEach((r) => r());
      previewRevokesRef.current = [];
    };
  }, []);

  /** Fresh marketing entry (?new=1): clear tab session so onboarding starts clean; refresh keeps sessionStorage. */
  useLayoutEffect(() => {
    if (!isWallpaper || !newWallpaperSession || editCartItemId || loadDesignCode) return;
    void clearWallpaperSession().catch(() => {});
    setWallpaperDimsConfirmed(false);
    setShowWallpaperOnboarding(true);
    setElements([]);
    setHistory([[]]);
    setHistoryIndex(0);
    setSelectedId(null);
    setWallpaperPanZoom(defaultWallpaperPanZoom());
    setWallpaperMode('mural');
    setOnboardWidthInput('300');
    setOnboardHeightInput('250');
    setWallpaperWidth(300);
    setWallpaperHeight(250);
    setWidthInput('300');
    setHeightInput('250');
    setDesignCode(null);
    router.replace(`${pathname}?product=wallpaper`, { scroll: false });
  }, [isWallpaper, newWallpaperSession, editCartItemId, loadDesignCode, pathname, router]);

  // --- Mobile touch scroll prevention ---
  useEffect(() => {
    if (window.innerWidth < 768) {
      document.documentElement.style.overflow = 'hidden';
      document.documentElement.style.height = '100%';
      document.body.style.overflow = 'hidden';
      document.body.style.position = 'fixed';
      document.body.style.width = '100%';
      document.body.style.height = '100%';
      document.body.style.top = '0';
      document.body.style.left = '0';

      const preventScroll = (e: TouchEvent) => {
        const target = e.target as HTMLElement;
        if (!target.closest('input, button, select, textarea, [role="slider"]')) {
          if (target.closest('.konvajs-content, canvas')) {
            // allow canvas interactions
          } else {
            e.preventDefault();
          }
        }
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

  // --- History helpers ---

  // --- Auto-detect orientation for wallpaper (always 16:9 for consistency) ---
  useEffect(() => {
    if (!isWallpaper) return;
    acceptLoadedDesign();
    setOrientation('horizontal');
  }, [isWallpaper]);

  useEffect(() => {
    if (!editCartItemId || loadDesignCode) return;
    const c = getItemById(editCartItemId)?.customization;
    if (!c || (c.productType === 'wallpaper') !== isWallpaper) return;
    acceptLoadedDesign();
    if (!isWallpaper) {
      setPaperSize(c.paperSize || 'A4');
      setOrientation(c.orientation || 'vertical');
    }
    if (c.designCode) setDesignCode(c.designCode);
    if (typeof c.wallpaperWidth === 'number' && typeof c.wallpaperHeight === 'number') {
      setWallpaperWidth(c.wallpaperWidth);
      setWallpaperHeight(c.wallpaperHeight);
      setWidthInput(String(c.wallpaperWidth));
      setHeightInput(String(c.wallpaperHeight));
      setOnboardWidthInput(String(c.wallpaperWidth));
      setOnboardHeightInput(String(c.wallpaperHeight));
    }
    if (c.wallpaperMode === 'repeat' || c.wallpaperMode === 'mural') {
      setWallpaperMode(c.wallpaperMode);
    }
    setWallpaperPanZoom(
      clampPanZoom({
        panU: typeof c.wallpaperPanU === 'number' ? c.wallpaperPanU : 0.5,
        panV: typeof c.wallpaperPanV === 'number' ? c.wallpaperPanV : 0.5,
        zoom: typeof c.wallpaperZoom === 'number' ? c.wallpaperZoom : 1,
      })
    );
    if (isWallpaper) {
      setWallpaperDimsConfirmed(true);
      setShowWallpaperOnboarding(false);
    }
    if (!c.elements?.length) return;
    let active = true;
    const cleanups: (() => void)[] = [];
    void Promise.all(c.elements.map(async el => {
      if (el.type !== 'image' || !el.fullImageUrl) return el;
      try {
        const image = await buildEditorPreviewFromUrl(el.fullImageUrl);
        if (active) cleanups.push(image.revoke);
        else image.revoke();
        return { ...el, src: image.previewUrl };
      } catch {
        return el;
      }
    })).then(restored => {
      if (active) {
        acceptLoadedDesign();
        setElements(restored);
        setHistory([restored]);
        setHistoryIndex(0);
      }
    });
    return () => {
      active = false;
      cleanups.forEach(revoke => revoke());
    };
  }, [isWallpaper, editCartItemId, loadDesignCode, getItemById]);

  /** Hydrate wallpaper draft from sessionStorage (same tab; survives refresh). Skipped for ?code= and ?edit=. */
  useEffect(() => {
    if (!isWallpaper || loadDesignCode || editCartItemId) return;
    let active = true;
    void (async () => {
    try {
      const raw = await readWallpaperSessionRaw();
      if (!active) return;
      if (!raw) {
        setWallpaperDimsConfirmed(false);
        setShowWallpaperOnboarding(true);
        return;
      }
      const parsed = JSON.parse(raw) as WallpaperDraftV1;
      if (parsed.v !== WALLPAPER_DRAFT_VERSION || !Array.isArray(parsed.elements)) {
        setWallpaperDimsConfirmed(false);
        setShowWallpaperOnboarding(true);
        return;
      }
      initialWallpaperDraft.current = raw;
      acceptLoadedDesign();
      setWallpaperWidth(parsed.wallpaperWidth);
      setWallpaperHeight(parsed.wallpaperHeight);
      setWidthInput(String(parsed.wallpaperWidth));
      setHeightInput(String(parsed.wallpaperHeight));
      setOnboardWidthInput(String(parsed.wallpaperWidth));
      setOnboardHeightInput(String(parsed.wallpaperHeight));
      setWallpaperMode(parsed.wallpaperMode === 'repeat' ? 'repeat' : 'mural');
      setWallpaperPanZoom(clampPanZoom(parsed.wallpaperPanZoom ?? defaultWallpaperPanZoom()));
      setOrientation(parsed.orientation === 'horizontal' ? 'horizontal' : 'vertical');
      if (parsed.designCode) setDesignCode(parsed.designCode);
      const rawEls = parsed.elements || [];
      void (async () => {
        previewRevokesRef.current.forEach((r) => r());
        previewRevokesRef.current = [];
        const enriched = await Promise.all(
          rawEls.map(async (el) => {
            if (el.type !== 'image') return el;
            const full = el.fullImageUrl || (el.src?.startsWith('http') ? el.src : undefined);
            if (!full) return el;
            try {
              const p = await buildEditorPreviewFromUrl(full);
              previewRevokesRef.current.push(p.revoke);
              return {
                ...el,
                src: p.previewUrl,
                fullImageUrl: full,
                sourceWidth: p.sourceWidth,
                sourceHeight: p.sourceHeight,
              };
            } catch {
              return { ...el, fullImageUrl: full, src: full };
            }
          })
        );
        if (!active) return;
        acceptLoadedDesign();
        setElements(enriched);
        setHistory([enriched]);
        setHistoryIndex(0);
        setWallpaperDimsConfirmed(true);
        setShowWallpaperOnboarding(false);
      })();
    } catch {
      setWallpaperDimsConfirmed(false);
      setShowWallpaperOnboarding(true);
    }
    })();
    return () => { active = false };
  }, [isWallpaper, loadDesignCode, editCartItemId]);

  useEffect(() => {
    if (!loadDesignCode) {
      designLoadedFromUrlRef.current = null;
      return;
    }
    if (designLoadedFromUrlRef.current === loadDesignCode) return;
    designLoadedFromUrlRef.current = loadDesignCode;

    const loadSavedDesign = async () => {
      try {
        const response = await fetch(`/api/bsc/designs?code=${loadDesignCode}`);
        const data = await response.json();

        if (!data.success || !data.design) {
          toast.error('Dizajn nije pronađen.');
          return;
        }

        const saved = data.design.design_data || {};
        const rawElements: CanvasElement[] = saved.elements || [];
        previewRevokesRef.current.forEach((r) => r());
        previewRevokesRef.current = [];
        const enriched = await Promise.all(
          rawElements.map(async (el) => {
            if (el.type !== 'image') return el;
            const full = el.fullImageUrl || (el.src?.startsWith('http') ? el.src : undefined);
            if (!full) return el;
            try {
              const p = await buildEditorPreviewFromUrl(full);
              previewRevokesRef.current.push(p.revoke);
              return {
                ...el,
                src: p.previewUrl,
                fullImageUrl: full,
                sourceWidth: p.sourceWidth,
                sourceHeight: p.sourceHeight,
              };
            } catch {
              return { ...el, fullImageUrl: full, src: full };
            }
          })
        );
        acceptLoadedDesign();
        setElements(enriched);
        setOrientation(saved.orientation || (saved.productType === 'wallpaper' ? 'horizontal' : 'vertical'));
        if (saved.productType !== 'wallpaper' && saved.paperSize) {
          setPaperSize(saved.paperSize);
        }
        if (saved.productType === 'wallpaper') {
          const nextWidth = Number(saved.wallpaperWidth || 300);
          const nextHeight = Number(saved.wallpaperHeight || 250);
          setWallpaperWidth(nextWidth);
          setWallpaperHeight(nextHeight);
          setWidthInput(String(nextWidth));
          setHeightInput(String(nextHeight));
          setOnboardWidthInput(String(nextWidth));
          setOnboardHeightInput(String(nextHeight));
          setWallpaperMode(saved.wallpaperMode === 'repeat' ? 'repeat' : 'mural');
          setWallpaperPanZoom(
            clampPanZoom({
              panU: typeof saved.wallpaperPanU === 'number' ? saved.wallpaperPanU : 0.5,
              panV: typeof saved.wallpaperPanV === 'number' ? saved.wallpaperPanV : 0.5,
              zoom: typeof saved.wallpaperZoom === 'number' ? saved.wallpaperZoom : 1,
            })
          );
          setWallpaperDimsConfirmed(true);
          setShowWallpaperOnboarding(false);
        }
        setDesignCode(loadDesignCode);
        toast.success('Dizajn učitan!');
      } catch (error) {
        console.error('Failed to load 2D design:', error);
        toast.error('Greška pri učitavanju dizajna.');
      }
    };

    void loadSavedDesign();
  }, [loadDesignCode]);

  // Compute max mural dimensions from first image element (at 100 DPI)
  useEffect(() => {
    if (!isWallpaper) {
      setMuralMaxDims(null);
      return;
    }
    const imgEl = elements.find((e) => e.type === 'image' && (e.src || e.fullImageUrl));
    if (!imgEl) {
      setMuralMaxDims(null);
      return;
    }
    if (imgEl.sourceWidth && imgEl.sourceHeight) {
      const pxPerCm = WALLPAPER_REPEAT_TILE_MODEL_DPI / 2.54;
      setMuralMaxDims({
        width: Math.round(imgEl.sourceWidth / pxPerCm),
        height: Math.round(imgEl.sourceHeight / pxPerCm),
      });
      return;
    }
    const loadSrc = imgEl.fullImageUrl || imgEl.src;
    if (!loadSrc) {
      setMuralMaxDims(null);
      return;
    }
    const img = new window.Image();
    img.onload = () => {
      const pxPerCm = WALLPAPER_REPEAT_TILE_MODEL_DPI / 2.54;
      setMuralMaxDims({
        width: Math.round(img.naturalWidth / pxPerCm),
        height: Math.round(img.naturalHeight / pxPerCm),
      });
    };
    img.src = loadSrc;
  }, [isWallpaper, elements]);

  /** Persist wallpaper editor draft (localStorage). */
  useEffect(() => {
    if (!isWallpaper || !wallpaperDimsConfirmed || editCartItemId || loadDesignCode) return;
    const t = window.setTimeout(() => {
      try {
        if (leavingWallpaper.current) return;
        const draft: WallpaperDraftV1 = {
          v: WALLPAPER_DRAFT_VERSION,
          wallpaperWidth,
          wallpaperHeight,
          wallpaperMode,
          wallpaperPanZoom: clampPanZoom(wallpaperPanZoom),
          elements: persistElementsForDesign(elements),
          orientation,
          designCode,
        };
        void writeWallpaperSessionRaw(JSON.stringify(draft)).catch(() => toast.error('Nema dovoljno prostora za čuvanje radne verzije.'));
      } catch {
        /* quota */
      }
    }, 500);
    return () => window.clearTimeout(t);
  }, [
    isWallpaper,
    editCartItemId,
    loadDesignCode,
    wallpaperDimsConfirmed,
    wallpaperWidth,
    wallpaperHeight,
    wallpaperMode,
    wallpaperPanZoom,
    elements,
    orientation,
    designCode,
  ]);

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

  // --- Image upload (downscaled preview in editor; full file via direct upload) ---
  const handleImageUpload = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;

      if (isWallpaper && !wallpaperDimsConfirmed) {
        toast.error('Prvo potvrdite dimenzije zida.');
        setShowWallpaperOnboarding(true);
        return;
      }

      const isPdfUpload =
        file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

      if (isWallpaper) {
        if (!file.type.startsWith('image/') && !isPdfUpload) {
          toast.error('Za tapete izaberite sliku (PNG, JPEG, …) ili PDF (samo prva stranica).');
          return;
        }
      } else if (!file.type.startsWith('image/')) {
        toast.error('Izaberite sliku.');
        return;
      }

      setIsUploading(true);
      const toastId = toast.loading(
        isPdfUpload
          ? 'Priprema pregleda PDF-a (prva stranica)…'
          : isWallpaper
            ? 'Priprema pregleda…'
            : 'Priprema pregleda slike…'
      );

      previewRevokesRef.current.forEach((r) => r());
      previewRevokesRef.current = [];

      // --- Try client-side preview first ---
      let preview: Awaited<ReturnType<typeof buildEditorPreviewFromFile>> | null = null;
      try {
        preview = await buildEditorPreviewFromFile(file);
        previewRevokesRef.current.push(preview.revoke);
      } catch (err) {
        console.warn('Client-side preview failed, will use server-side after upload:', err);
      }

      if (isPdfUpload && !preview) {
        toast.error(
          'Pregled PDF-a nije uspio u pregledniku. Pokušajte drugu datoteku ili sačuvajte prvu stranicu kao PNG ili JPEG.',
          { id: toastId, duration: 7000 }
        );
        setIsUploading(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
      }

      // Read header dimensions even if preview failed (for DPI math)
      let headerSourceWidth = 0;
      let headerSourceHeight = 0;
      if (!preview) {
        try {
          const { readRasterImageDimensions } = await import('@/editors/bsc/lib/readRasterImageDimensions');
          const dims = await readRasterImageDimensions(file);
          if (dims) {
            headerSourceWidth = dims.width;
            headerSourceHeight = dims.height;
          }
        } catch { /* ignore */ }
      }

      // When no client preview but we have header dims, create a placeholder so
      // the canvas shows a correctly-proportioned tile/mural with loading text.
      // Do NOT auto-fit the placeholder — only auto-fit the real preview to avoid
      // a race where the placeholder-fit sets autoFit:false before the real preview arrives.
      let placeholderUrl: string | undefined;
      if (!preview && headerSourceWidth > 0 && headerSourceHeight > 0) {
        const ph = createUploadPlaceholder(headerSourceWidth, headerSourceHeight);
        placeholderUrl = ph.url;
      }

      try {
        const elementId = `img_${Date.now()}`;

        // For placeholder (no client preview), position it to cover the canvas area.
        // Element coords are RELATIVE to canvasArea origin (PosterCanvas adds area.x/y).
        let phX = 0, phY = 0, phW = 100, phH = 100;
        if (!preview && placeholderUrl && canvasRef.current) {
          const area = canvasRef.current.getCanvasArea();
          const srcW = headerSourceWidth || 1;
          const srcH = headerSourceHeight || 1;
          // Cover-fit: scale so image covers entire canvas area
          const ratio = Math.max(area.width / srcW, area.height / srcH);
          phW = Math.round(srcW * ratio);
          phH = Math.round(srcH * ratio);
          // Center (relative coords — do NOT add area.x/y)
          phX = Math.round((area.width - phW) / 2);
          phY = Math.round((area.height - phH) / 2);
        }

        const optimisticElement: CanvasElement = {
          id: elementId,
          type: 'image',
          x: preview ? 0 : phX,
          y: preview ? 0 : phY,
          width: preview ? 100 : phW,
          height: preview ? 100 : phH,
          rotation: 0,
          src: preview?.previewUrl ?? placeholderUrl ?? undefined,
          sourceWidth: preview?.sourceWidth ?? (headerSourceWidth || undefined),
          sourceHeight: preview?.sourceHeight ?? (headerSourceHeight || undefined),
          sourceMime: isPdfUpload ? file.type?.trim() || 'application/pdf' : file.type || undefined,
          autoFit: !!(preview || placeholderUrl), // auto-fit both preview and placeholder
        };

        const optimisticElements = isWallpaper
          ? [...elements.filter((element) => element.type !== 'image'), optimisticElement]
          : [...elements, optimisticElement];
        setElements(optimisticElements);
        pushHistory(optimisticElements);
        setSelectedId(optimisticElement.id);

        if ((!process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_ARTWORK_STORAGE !== "bucket") && preview) {
          const original = await new Promise<string>((resolve,reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(String(reader.result))
            reader.onerror = () => reject(reader.error)
            reader.readAsDataURL(file)
          })
          setElements(prev => prev.map(el => el.id === elementId ? { ...el, fullImageUrl: original } : el))
          toast.success('Datoteka je spremna.', {id:toastId})
          return
        }
        // --- Presign ---
        toast.loading(preview ? 'Priprema slanja…' : 'Prijenos velike datoteke u toku…', { id: toastId });

        const presignRes = await fetch('/api/bsc/upload/presign', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            folder: 'graphics',
            productType,
            fileSize: file.size,
            originalName: file.name,
            maxSizeMB: isWallpaper ? 5120 : 512,
          }),
        });

        let presignData: {
          success?: boolean;
          error?: string;
          bucket?: string;
          path?: string;
          token?: string;
          publicUrl?: string;
          contentType?: string;

        };
        try {
          presignData = await presignRes.json();
        } catch {
          toast.error('Neispravan odgovor servera za učitavanje.', { id: toastId });
          return;
        }

        if (
          !presignRes.ok ||
          !presignData.success ||
          !presignData.path ||
          !presignData.bucket ||
          !presignData.publicUrl
        ) {
          toast.error(
            presignData.error || `Priprema slanja nije uspjela (${presignRes.status}).`,
            { id: toastId, duration: 5000 }
          );
          return;
        }

        toast.dismiss(toastId);
        setUploadProgress(0);

        const uploadedUrl = presignData.publicUrl;
        const tusContentType = file.type?.trim() || presignData.contentType || 'application/octet-stream';

        // --- TUS resumable upload ---
        await new Promise<void>((resolve, reject) => {
          const handle = startTusUpload({
            file,
            bucket: presignData.bucket!,
            objectPath: presignData.path!,
            contentType: tusContentType,
            authToken: presignData.token,
            onProgress(fraction) {
              setUploadProgress(Math.round(fraction * 100));
            },
            onError(err) {
              reject(err);
            },
            onSuccess() {
              resolve();
            },
          });
          tusAbortRef.current = handle;
        });

        tusAbortRef.current = null;

        // --- If no client-side preview, generate server-side preview now ---
        if (!preview) {
          toast.loading('Pravljenje pregleda…', { id: toastId });
          try {
            const serverPreview = await buildServerSidePreview(
              presignData.bucket!,
              presignData.path!,
              headerSourceWidth || undefined,
              headerSourceHeight || undefined,
            );
            previewRevokesRef.current.push(serverPreview.revoke);
            // Use functional updater to avoid stale closure
            setElements((prev) => {
              const updated = prev.map((el) =>
                el.id === elementId
                  ? {
                      ...el,
                      src: serverPreview.previewUrl,
                      fullImageUrl: uploadedUrl,
                      sourceWidth: serverPreview.sourceWidth || el.sourceWidth,
                      sourceHeight: serverPreview.sourceHeight || el.sourceHeight,
                      autoFit: true,
                    }
                  : el
              );
              pushHistory(updated);
              return updated;
            });
            toast.success(
              isPdfUpload
                ? isWallpaper && elements.some((element) => element.type === 'image')
                  ? 'PDF je zamijenjen (prva stranica).'
                  : 'PDF je dodan (prva stranica).'
                : isWallpaper && elements.some((element) => element.type === 'image')
                  ? 'Slika je zamijenjena!'
                  : 'Slika je dodana!',
              { id: toastId, duration: 3500 }
            );
          } catch (previewErr) {
            console.error('Server-side preview failed:', previewErr);
            // Still save the URL even without preview
            setElements((prev) => {
              const updated = prev.map((el) =>
                el.id === elementId ? { ...el, fullImageUrl: uploadedUrl } : el
              );
              pushHistory(updated);
              return updated;
            });
            toast.error(
              previewErr instanceof Error
                ? previewErr.message
                : 'Datoteka je učitana, ali se pregled nije mogao napraviti. Koristit će se pri narudžbi.',
              { id: toastId, duration: 6000 }
            );
          }
        } else {
          setElements((prev) => {
            const updated = prev.map((element) =>
              element.id === elementId
                ? { ...element, fullImageUrl: uploadedUrl }
                : element
            );
            pushHistory(updated);
            return updated;
          });
          toast.success(
            isPdfUpload
              ? isWallpaper && elements.some((element) => element.type === 'image')
                ? 'PDF je zamijenjen (prva stranica).'
                : 'PDF je dodan (prva stranica).'
              : isWallpaper && elements.some((element) => element.type === 'image')
                ? 'Slika je zamijenjena!'
                : 'Slika je dodana!',
            { duration: 3500 }
          );
        }
      } catch (err) {
        console.error('Upload failed:', err);
        toast.error('Prijenos nije uspio. Pokušajte ponovo.', { duration: 4000 });
      } finally {
        setIsUploading(false);
        setUploadProgress(0);
        tusAbortRef.current = null;
      }

      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    },
    [elements, isWallpaper, productType, pushHistory, wallpaperDimsConfirmed]
  );

  const wallpaperSuitability = useMemo(() => {
    if (!isWallpaper) return null;
    const imgEl = elements.find((e) => e.type === 'image' && e.sourceWidth && e.sourceHeight);
    if (!imgEl?.sourceWidth || !imgEl?.sourceHeight) return null;
    return computeWallpaperSuitability({
      wallWidthCm: wallpaperWidth,
      wallHeightCm: wallpaperHeight,
      sourceWidth: imgEl.sourceWidth,
      sourceHeight: imgEl.sourceHeight,
      mode: wallpaperMode,
      sourceMime: imgEl.sourceMime,
      sourceFileNameHint: fileNameFromAssetUrl(imgEl.fullImageUrl || imgEl.src),
      printDpi: WALLPAPER_PRINT_DPI,
    });
  }, [isWallpaper, elements, wallpaperWidth, wallpaperHeight, wallpaperMode]);

  const onboardingDimsValid = useMemo(() => {
    const w = parseInt(onboardWidthInput, 10);
    const h = parseInt(onboardHeightInput, 10);
    return (
      Number.isFinite(w) &&
      Number.isFinite(h) &&
      w >= WALL_MIN_CM &&
      h >= WALL_MIN_CM &&
      w <= WALL_MAX_CM &&
      h <= WALL_MAX_CM
    );
  }, [onboardWidthInput, onboardHeightInput]);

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

  // --- Download (unused in UI but defined) ---
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const handleDownload = useCallback(() => {
    if (canvasRef.current) {
      const dataUrl = canvasRef.current.exportImage();
      if (dataUrl) {
        const link = document.createElement('a');
        link.download = `${isWallpaper ? 'wallpaper' : 'poster'}-design.png`;
        link.href = dataUrl;
        link.click();
        toast.success('Dizajn preuzet!');
      }
    }
  }, []);

  // --- Add to cart ---
  const handleAddToCart = useCallback(async () => {
    if (elements.length === 0) {
      toast.error(`Dodajte bar jednu sliku ili tekst na ${isWallpaper ? 'tapetu' : 'platno'}.`);
      return;
    }

    if (isWallpaper && !wallpaperDimsConfirmed) {
      toast.error('Dimenzije zida su obavezne za tapetu.');
      setShowDimsModal(true);
      return;
    }

    if (isWallpaper) {
      const imgForRes = elements.find((e) => e.type === 'image' && e.sourceWidth && e.sourceHeight);
      if (imgForRes?.sourceWidth && imgForRes?.sourceHeight) {
        const s = computeWallpaperSuitability({
          wallWidthCm: wallpaperWidth,
          wallHeightCm: wallpaperHeight,
          sourceWidth: imgForRes.sourceWidth,
          sourceHeight: imgForRes.sourceHeight,
          mode: wallpaperMode,
          sourceMime: imgForRes.sourceMime,
          sourceFileNameHint: fileNameFromAssetUrl(imgForRes.fullImageUrl || imgForRes.src),
          printDpi: WALLPAPER_PRINT_DPI,
        });
        if (s.flags.blocksCheckout) {
          toast.error(
            'Ova slika nije dovoljno jaka za ovu veličinu zida. Izaberite jaču datoteku ili manji zid prije narudžbe.'
          );
          return;
        }
      }
    }

    const missingPrintUrl = elements.some(
      (el) => el.type === 'image' && !el.fullImageUrl
    );
    if (missingPrintUrl) {
      toast.error('Pričekajte da se prijenos datoteke završi (potpuna datoteka na serveru).');
      return;
    }

    let previewImage = '';
    if (canvasRef.current) {
      previewImage = canvasRef.current.exportThumbnail(400) || '';
    }

    const firstImage = elements.find((e) => e.type === 'image');

    try {
      await addItem({
      productId: isWallpaper ? 'wallpaper-2d' : 'poster-2d',
      productName: isWallpaper
        ? `Tapeta ${wallpaperMode === 'mural' ? 'Mural' : 'Ponavljanje'} ${wallpaperWidth} × ${wallpaperHeight} cm`
        : `Slika na platnu ${paperSize} (${ORIENTATION_LABELS[orientation]})`,
      productImage: previewImage || '/bsc/placeholder.png',
      productSlug: isWallpaper ? 'wallpaper' : 'poster',
      ...(isWallpaper ? {} : { color: orientation }),
      quantity: 1,
      unitPrice: isWallpaper ? 35 : 25,
      isPersonalized: true,
      customization: {
        previewImage,
        elements: elements.map(e => ({ ...e, src: e.fullImageUrl || e.src })),
        paperSize,
        orientation,
        allImages: elements
          .filter((e) => e.type === 'image')
          .map((e) => e.fullImageUrl || ''),
        designCode: designCode || undefined,
        productType: isWallpaper ? 'wallpaper' : 'poster',
        wallpaperWidth: isWallpaper ? wallpaperWidth : undefined,
        wallpaperHeight: isWallpaper ? wallpaperHeight : undefined,
        wallpaperMode: isWallpaper ? wallpaperMode : undefined,
        wallpaperPanU: isWallpaper ? wallpaperPanZoom.panU : undefined,
        wallpaperPanV: isWallpaper ? wallpaperPanZoom.panV : undefined,
        wallpaperZoom: isWallpaper ? wallpaperPanZoom.zoom : undefined,
        imageWidth: firstImage?.sourceWidth || undefined,
        imageHeight: firstImage?.sourceHeight || undefined,
      },
      });
    } catch {
      toast.error('Dizajn se nije mogao sačuvati u korpi. Provjerite slobodan prostor i pokušajte ponovo.');
      return;
    }

    if (isWallpaper) {
      void clearWallpaperSession().catch(() => {});
    }

    toast.success(`${isWallpaper ? 'Tapeta je dodana' : 'Slika na platnu je dodana'} u korpu!`);
    router.push('/korpa');
  }, [
    elements,
    orientation,
    paperSize,
    addItem,
    router,
    designCode,
    isWallpaper,
    wallpaperWidth,
    wallpaperHeight,
    wallpaperMode,
    wallpaperDimsConfirmed,
    wallpaperPanZoom,
  ]);

  // --- Save design ---
  const handleSaveDesign = useCallback(async () => {
    if (elements.length === 0) {
      toast.error('Dodajte bar jedan element.');
      return;
    }

    if (isWallpaper && !wallpaperDimsConfirmed) {
      toast.error('Dimenzije zida su obavezne za tapetu.');
      setShowDimsModal(true);
      return;
    }

    if (elements.some((el) => el.type === 'image' && !el.fullImageUrl)) {
      toast.error('Pričekajte da se prijenos svih datoteka završi prije čuvanja.');
      return;
    }

    setIsSaving(true);

    try {
      const previewImage = canvasRef.current?.exportImage() || '';
      const designData = {
        elements: persistElementsForDesign(elements),
        orientation,
        paperSize: isWallpaper ? `${wallpaperWidth}x${wallpaperHeight}cm` : paperSize,
        productType,
        ...(isWallpaper
          ? {
              wallpaperWidth,
              wallpaperHeight,
              wallpaperMode,
              wallpaperPanU: wallpaperPanZoom.panU,
              wallpaperPanV: wallpaperPanZoom.panV,
              wallpaperZoom: wallpaperPanZoom.zoom,
            }
          : {}),
      };

      const payload = {
        productId: null,
        modelPath: null,
        productName: isWallpaper
          ? `Tapeta ${wallpaperWidth} × ${wallpaperHeight} cm`
          : `Slika na platnu ${paperSize} (${ORIENTATION_LABELS[orientation]})`,
        designData,
        previewUrl: previewImage,
      };

      if (designCode) {
        // Update existing design
        const res = await fetch('/api/bsc/designs', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: designCode, designData, previewUrl: previewImage }),
        });
        const data = await res.json();
        if (data.success) {
          toast.success('Dizajn je ažuriran!');
          await bookmarkDesign(data.code || designCode, payload.productName);
          acceptSavedDesign();
          setShowSaveModal(true);
        } else {
          toast.error('Greška pri ažuriranju dizajna.');
        }
      } else {
        // Create new design
        const res = await fetch('/api/bsc/designs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (data.success && data.code) {
          setDesignCode(data.code);
          await bookmarkDesign(data.code || designCode, payload.productName);
          acceptSavedDesign();
          setShowSaveModal(true);
          toast.success('Dizajn je sačuvan!');
        } else {
          toast.error('Greška pri čuvanju dizajna.');
        }
      }
    } catch {
      toast.error('Greška pri čuvanju.');
    } finally {
      setIsSaving(false);
    }
  }, [
    elements,
    orientation,
    paperSize,
    designCode,
    isWallpaper,
    productType,
    wallpaperWidth,
    wallpaperHeight,
    wallpaperDimsConfirmed,
    wallpaperMode,
    wallpaperPanZoom,
  ]);

  // --- Copy code ---
  const handleCopyCode = useCallback(() => {
    if (designCode) {
      const link = new URL(`/studio/print?product=${productType}&code=${designCode}`, window.location.origin);
      navigator.clipboard.writeText(link.href)
        .then(() => toast.success('Link kopiran!'))
        .catch(() => toast.error('Kopirajte link ručno.'));
    }
  }, [designCode, productType]);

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
  const wallDimsCmStable = useMemo(
    () =>
      isWallpaper && wallpaperWidth > 0 && wallpaperHeight > 0
        ? { width: wallpaperWidth, height: wallpaperHeight }
        : undefined,
    [isWallpaper, wallpaperWidth, wallpaperHeight]
  );

  const selectedElement = elements.find((e) => e.id === selectedId);
  const isSelectedText = selectedElement?.type === 'text';

  // ========= JSX =========
  return (
    <div className="h-[100dvh] md:h-[calc(100vh-5rem)] bg-zinc-900 flex flex-col lg:flex-row overflow-hidden">
      {/* ===== CANVAS AREA ===== */}
      <div className="flex-1 relative order-1 min-h-0 flex flex-col">
        {/* Spacer for the top toolbar so the canvas container below doesn't include it */}
        <div className="h-14 flex-shrink-0" />
        {/* Canvas with background — responsive: 9:16 on mobile, 16:9 on desktop */}
        <div
          className={`relative w-full flex-1 min-h-0 bg-zinc-900 ${
            isWallpaper
              ? ''
              : 'bg-no-repeat bg-center bg-contain bg-[image:url(/bsc/2d-Editor-Poster-Background/PosterBG-9-16-ratio.png)] md:bg-[image:url(/bsc/2d-Editor-Poster-Background/PosterBG-16-9-ratio.png)]'
          }`}
        >
          <PosterCanvas
            ref={canvasRef}
            orientation={orientation}
            elements={elements}
            selectedId={selectedId}
            onSelect={handleSelect}
            onElementsChange={handleElementsChange}
            sizeLabel={`${getFormatDimensions(paperSize, orientation)}`}
            productType={productType}
            wallDimsCm={wallDimsCmStable}
            wallpaperMode={isWallpaper ? wallpaperMode : undefined}
            wallpaperPanZoom={isWallpaper ? wallpaperPanZoom : undefined}
            onWallpaperPanZoomChange={
              isWallpaper ? (next) => setWallpaperPanZoom(clampPanZoom(next)) : undefined
            }
          />
        </div>

        {/* ── Desktop toolbar (hidden on mobile) ── */}
        <div className="hidden lg:flex absolute top-3 left-3 right-3 items-center justify-between pointer-events-none z-30">
          <div className="flex items-center gap-2 pointer-events-auto">
            <h1 className="text-white font-semibold bg-black/30 backdrop-blur-sm px-3 py-1.5 rounded-full text-sm">
              {isWallpaper ? 'Tapeta' : 'Slika na platnu'}
              {designCode && (
                <span className="ml-2 text-xs text-violet-300">({designCode})</span>
              )}
            </h1>
          </div>
          <div className="flex items-center gap-1.5 pointer-events-auto">
            {isWallpaper && (
              <button
                onClick={() => setShowHelpModal(true)}
                className="p-2 bg-black/20 backdrop-blur-sm text-white/70 hover:text-white hover:bg-black/40 rounded-lg transition-all"
                title="Pomoć"
              >
                <HelpCircle className="w-4 h-4" />
              </button>
            )}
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
              disabled={isSaving}
              className="flex items-center gap-2 px-3 py-2 bg-black/20 backdrop-blur-sm text-white/70 hover:text-white hover:bg-black/40 rounded-lg transition-all disabled:opacity-50"
              title="Sačuvaj dizajn"
            >
              <Save className={`w-4 h-4 ${isSaving ? 'animate-pulse' : ''}`} />
              <span className="text-sm font-medium">{isSaving ? 'Čuvam...' : 'Sačuvaj'}</span>
            </button>
            <button
              onClick={handleAddToCart}
              disabled={isSaving || isUploading || elements.length === 0 || (isWallpaper && !wallpaperDimsConfirmed)}
              className="flex items-center gap-2 px-4 py-2 bg-[#def718] hover:bg-[#ebff64] text-black rounded-lg transition-all disabled:opacity-50 shadow-lg shadow-violet-600/25"
            >
              <ShoppingCart className={`w-4 h-4 ${isSaving ? 'animate-pulse' : ''}`} />
              <span className="text-sm font-semibold">Naruči</span>
            </button>
          </div>
        </div>

        {/* ── Mobile toolbar (hidden on desktop) ── */}
        <div className="lg:hidden absolute top-0 left-0 right-0 z-[25] bg-black border-b border-white/10">
          <div className="flex items-center justify-between px-2.5 py-2">
            {/* Left: Title */}
            <h1 className="text-white font-semibold text-sm px-3 py-1.5 bg-white/[0.08] rounded-lg tracking-wide">
              {isWallpaper ? 'Tapeta' : 'Slika na platnu'}
              {designCode && (
                <span className="ml-1.5 text-[11px] text-violet-300 font-normal">({designCode})</span>
              )}
            </h1>

            {/* Right: Actions */}
            <div className="flex items-center gap-1.5">
              {isWallpaper && (
                <button
                  onClick={() => setShowHelpModal(true)}
                  className="p-2.5 text-zinc-400 hover:text-white hover:bg-white/10 rounded-lg transition-all"
                >
                  <HelpCircle className="w-5 h-5" />
                </button>
              )}
              <button
                onClick={undo}
                disabled={historyIndex <= 0}
                className="p-2.5 text-zinc-400 hover:text-white hover:bg-white/10 rounded-lg transition-all disabled:opacity-25 disabled:hover:bg-transparent"
              >
                <Undo2 className="w-5 h-5" />
              </button>
              <button
                onClick={redo}
                disabled={historyIndex >= history.length - 1}
                className="p-2.5 text-zinc-400 hover:text-white hover:bg-white/10 rounded-lg transition-all disabled:opacity-25 disabled:hover:bg-transparent"
              >
                <Redo2 className="w-5 h-5" />
              </button>

              {/* Separator */}
              <div className="w-px h-6 bg-white/10 mx-0.5" />

              <button
                onClick={handleSaveDesign}
                disabled={isSaving}
                className="p-2.5 text-zinc-400 hover:text-white hover:bg-white/10 rounded-lg transition-all disabled:opacity-50"
                title="Sačuvaj"
              >
                <Save className={`w-5 h-5 ${isSaving ? 'animate-pulse' : ''}`} />
              </button>
              <button
                onClick={handleAddToCart}
                disabled={isSaving || isUploading || elements.length === 0 || (isWallpaper && !wallpaperDimsConfirmed)}
                className="ml-0.5 flex items-center gap-1.5 px-3.5 py-2 bg-[#def718] hover:bg-[#ebff64] text-black text-sm font-semibold rounded-lg transition-all disabled:opacity-50 shadow-sm shadow-violet-600/30"
              >
                <ShoppingCart className={`w-4 h-4 ${isSaving ? 'animate-pulse' : ''}`} />
                <span>Naruči</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ===== LEFT SIDEBAR (elements panel) ===== */}
      <div className="order-2 lg:order-first bg-zinc-900/95 backdrop-blur-md flex-shrink-0 lg:w-[280px] flex flex-col min-h-0 max-h-[40%] lg:max-h-full lg:h-full overflow-hidden lg:border-r border-t lg:border-t-0 border-white/5">

        {isWallpaper ? (
          /* ====== WALLPAPER SIDEBAR (scrollable body; bottom bar + file input stay fixed below) ====== */
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain touch-pan-y scrollbar-thin">
            {/* Image upload area */}
            <div className="px-4 pt-4 pb-3">
              {elements.length === 0 ? (
                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploading || !wallpaperDimsConfirmed}
                  className="w-full flex flex-col items-center justify-center gap-2 py-6 border-2 border-dashed border-zinc-600 hover:border-violet-500 rounded-xl bg-zinc-800/50 hover:bg-zinc-800 text-zinc-400 hover:text-violet-400 transition-all duration-200 disabled:opacity-50"
                >
                  {isUploading ? (
                    <div className="w-6 h-6 border-2 border-violet-400 border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <Upload className="w-6 h-6" />
                  )}
                  <span className="text-xs font-medium">{isUploading ? 'Učitavanje...' : 'Dodaj sliku'}</span>
                  {isUploading && uploadProgress > 0 && (
                    <div className="w-full mt-2 space-y-1">
                      <div className="w-full h-1.5 bg-zinc-700 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-violet-500 rounded-full transition-all duration-300 ease-out"
                          style={{ width: `${uploadProgress}%` }}
                        />
                      </div>
                      <span className="text-[10px] text-violet-300 font-mono">{uploadProgress}%</span>
                    </div>
                  )}
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isUploading || !wallpaperDimsConfirmed}
                    className="flex-1 flex items-center justify-center gap-2 py-2.5 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 hover:border-zinc-600 text-zinc-200 rounded-xl text-xs font-medium transition-all duration-200 disabled:opacity-50"
                  >
                    {isUploading ? (
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    <span>Zamijeni</span>
                  </button>
                  <button
                    onClick={() => {
                      const newEls = elements.filter(e => e.type !== 'image');
                      setElements(newEls);
                      pushHistory(newEls);
                      setSelectedId(null);
                    }}
                    className="py-2.5 px-3 bg-zinc-800 hover:bg-red-500/20 border border-zinc-700 hover:border-red-500/30 text-zinc-400 hover:text-red-400 rounded-xl transition-all duration-200"
                    title="Obriši sliku"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              {isUploading && uploadProgress > 0 && elements.length > 0 && (
                <div className="mt-2 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] text-zinc-400">Prijenos datoteke</span>
                    <span className="text-[10px] text-violet-300 font-mono font-semibold">{uploadProgress}%</span>
                  </div>
                  <div className="w-full h-1.5 bg-zinc-700 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-violet-500 rounded-full transition-all duration-300 ease-out"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                  {(() => {
                    const imgEl = elements.find(el => el.type === 'image' && el.sourceWidth && el.sourceHeight);
                    if (!imgEl) return null;
                    return (
                      <p className="text-[10px] text-zinc-500 pt-0.5">
                        Rezolucija: <span className="text-zinc-400">{imgEl.sourceWidth} × {imgEl.sourceHeight} px</span>
                      </p>
                    );
                  })()}
                </div>
              )}
              {wallpaperDimsConfirmed && (
                <div className="mt-3 rounded-lg border border-zinc-700/50 bg-zinc-800/40 px-2.5 py-2 text-[10px] text-zinc-500 leading-relaxed space-y-1.5">
                  <p>
                    Za tapetu možete učitati običnu sliku (npr. JPG, PNG),{' '}
                    <span className="text-zinc-400">SVG</span> ili{' '}
                    <span className="text-zinc-400">PDF</span>.
                  </p>
                  <p>
                    Kod <span className="text-zinc-400">PDF</span>-a koristi se samo{' '}
                    <span className="text-zinc-400">prva stranica</span>.
                  </p>
                  <p>
                    Veći PDF može <span className="text-zinc-400">duže pripremiti pregled</span> — pričekajte malo.
                  </p>
                </div>
              )}
            </div>

            {/* Divider */}
            <div className="mx-4 h-px bg-gradient-to-r from-transparent via-zinc-700 to-transparent" />

            {/* Mode toggle */}
            <div className="px-4 py-3">
              <span className="text-[10px] uppercase tracking-widest text-zinc-500 font-semibold mb-2 block">Tip</span>
              <div className="flex gap-1 p-1 bg-zinc-800/80 rounded-xl border border-zinc-700/50">
                {(['mural', 'repeat'] as const).map((mode) => (
                  <button
                    key={mode}
                    onClick={() => {
                      setWallpaperMode(mode);
                    }}
                    className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold transition-all duration-200 ${
                      wallpaperMode === mode
                        ? 'bg-violet-600 text-white shadow-lg shadow-violet-600/25'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {mode === 'repeat' ? 'Ponavljanje' : 'Mural'}
                  </button>
                ))}
              </div>
            </div>

            {/* Divider */}
            <div className="mx-4 h-px bg-gradient-to-r from-transparent via-zinc-700 to-transparent" />

            {wallpaperMode === 'mural' && (
              <div className="px-4 py-3">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[10px] uppercase tracking-widest text-zinc-500 font-semibold">Zum</span>
                  <span className="text-[10px] text-violet-300 font-mono">{wallpaperPanZoom.zoom.toFixed(2)}×</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={2}
                  step={0.01}
                  value={wallpaperPanZoom.zoom}
                  onChange={(e) =>
                    setWallpaperPanZoom(
                      clampPanZoom({ ...wallpaperPanZoom, zoom: parseFloat(e.target.value) || 1 })
                    )
                  }
                  className="w-full h-2 accent-violet-500"
                />
                <p className="text-[10px] text-zinc-500 mt-1">1× do 2× — pomjerite sliku za poziciju.</p>
              </div>
            )}

            {/* Divider */}
            <div className="mx-4 h-px bg-gradient-to-r from-transparent via-zinc-700 to-transparent" />

            {/* Dimensions */}
            <div className="px-4 pt-3 pb-6">
              <span className="text-[10px] uppercase tracking-widest text-zinc-500 font-semibold mb-2 block">Dimenzije</span>
              <button
                onClick={() => {
                  setWidthInput(String(wallpaperWidth));
                  setHeightInput(String(wallpaperHeight));
                  setShowDimsModal(true);
                }}
                data-testid="wallpaper-wall-dims"
                className="w-full flex items-center gap-2 py-2.5 px-3.5 bg-zinc-800/80 hover:bg-zinc-700/80 border border-zinc-700/50 hover:border-zinc-600 rounded-xl transition-all duration-200 group"
              >
                <Maximize2 className="w-3.5 h-3.5 text-zinc-500 group-hover:text-violet-400 transition-colors" />
                <span className="text-sm font-semibold text-zinc-200">{wallpaperWidth} × {wallpaperHeight} <span className="text-zinc-500 font-normal text-xs">cm</span></span>
              </button>
              {wallpaperSuitability && (
                <div
                  data-testid={
                    wallpaperSuitability.flags.showQualityOverlay
                      ? 'wallpaper-quality-in-preview'
                      : undefined
                  }
                  className={`mt-3 rounded-lg border px-2.5 py-2.5 text-[11px] leading-snug ${wallpaperGradeCardClass(
                    wallpaperSuitability.grade
                  )}`}
                >
                  <div className="flex items-start justify-between gap-2 mb-1">
                    <p className="font-medium text-[12px] text-white/95 flex-1">
                      {wallpaperSuitability.ui.headline}
                    </p>
                    <span
                      className="shrink-0 text-[10px] tabular-nums px-1.5 py-0.5 rounded-md bg-black/25 text-white/80"
                      title="Ocjena za ovaj zid (0–100)"
                    >
                      {wallpaperSuitability.score}
                    </span>
                  </div>
                  {wallpaperSuitability.ui.body && (
                    <p className="text-[10px] text-white/85 mb-2 leading-snug">{wallpaperSuitability.ui.body}</p>
                  )}
                  <p className="text-[10px] text-white/70 leading-snug mb-2">
                    {wallpaperMode === 'repeat'
                      ? 'Način ponavljanja: motiv se ponavlja, pa je procjena malo tolerantnija nego kod murala preko cijelog zida.'
                      : 'Način murala: jedna slika prekriva cijeli zid — traži više detalja nego sitni uzorak.'}
                  </p>
                  <ul className="text-[10px] text-white/60 space-y-1 mb-2 list-disc list-inside leading-snug">
                    {wallpaperSuitability.ui.tips.slice(0, 3).map((t, i) => (
                      <li key={i}>{t}</li>
                    ))}
                  </ul>
                  <details className="group border-t border-white/10 pt-2 mt-1">
                    <summary className="cursor-pointer list-none text-[10px] text-zinc-400 hover:text-zinc-300 [&::-webkit-details-marker]:hidden">
                      <span className="inline-flex items-center gap-1">
                        Tehnički detalji (opciono)
                        <Info className="w-3.5 h-3.5 opacity-70" aria-hidden />
                      </span>
                    </summary>
                    <p className="mt-2 tabular-nums text-[10px] leading-relaxed text-white/65">
                      {wallpaperSuitability.ui.technicalLine}
                    </p>
                    <p className="mt-2 text-[10px] leading-relaxed text-white/55">
                      Tip datoteke u procjeni:{' '}
                      {wallpaperSuitability.metrics.assetKind === 'pdf'
                        ? 'PDF se za štampu pretvara u sliku od piksela.'
                        : wallpaperSuitability.metrics.assetKind === 'svg'
                          ? 'SVG se za štampu pretvara u sliku od piksela.'
                          : wallpaperSuitability.metrics.assetKind === 'raster'
                            ? 'rasterska slika.'
                            : 'tip nije poznat ili nije dostupan iz pregleda.'}{' '}
                      Ponavljanje i mural koriste istu osnovnu računicu piksela; ponavljanje dobiva blagu prilagodbu u
                      procjeni jer se motiv više puta ponavlja.
                    </p>
                  </details>
                </div>
              )}
              {wallpaperMode === 'mural' && muralMaxDims && (
                <p className="text-[10px] text-zinc-500 mt-3 pl-1 leading-snug">
                  Za najoštriji mogući rezultat idealan je zid do otprilike{' '}
                  <span className="text-violet-400/85 font-medium">
                    {muralMaxDims.width} × {muralMaxDims.height} cm
                  </span>
                  . Procjena za pregled — ne ograničava uređivanje.
                </p>
              )}
              {wallpaperMode === 'repeat' && muralMaxDims && (
                <p className="text-[10px] text-zinc-500 mt-3 pl-1 leading-snug">
                  Jedan motiv ponavljanja na zidu odgovara otprilike{' '}
                  <span className="text-violet-400/85 font-medium">
                    {muralMaxDims.width} × {muralMaxDims.height} cm
                  </span>
                  . Procjena za raspored uzorka.
                </p>
              )}
            </div>
          </div>
        ) : (
          /* ====== POSTER SIDEBAR ====== */
          <>
            {/* Orientation selector */}
            <div className="px-4 pt-4 pb-3">
              <span className="text-[10px] uppercase tracking-widest text-zinc-500 font-semibold mb-2 block">Orijentacija</span>
              <div className="flex gap-1 p-1 bg-zinc-800/80 rounded-xl border border-zinc-700/50">
                {(['vertical', 'horizontal'] as const).map((o) => (
                  <button
                    key={o}
                    onClick={() => setOrientation(o)}
                    className={`flex-1 flex items-center justify-center gap-2 py-2 px-2 rounded-lg text-xs font-semibold transition-all duration-200 ${
                      orientation === o
                        ? 'bg-violet-600 text-white shadow-lg shadow-violet-600/25'
                        : 'text-zinc-400 hover:text-zinc-200'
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
            <div className="mx-4 h-px bg-gradient-to-r from-transparent via-zinc-700 to-transparent" />

            {/* Size selector */}
            <div className="px-4 py-3">
              <span className="text-[10px] uppercase tracking-widest text-zinc-500 font-semibold mb-2 block">Veličina</span>
              <div className="relative">
                <button
                  onClick={() => setShowSizeDropdown(!showSizeDropdown)}
                  className="w-full flex items-center justify-between gap-2 py-2.5 px-3.5 bg-zinc-800/80 hover:bg-zinc-700/80 border border-zinc-700/50 hover:border-zinc-600 rounded-xl transition-all duration-200 group"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-zinc-200">{paperSize}</span>
                    <span className="text-xs text-zinc-500">{getFormatDimensions(paperSize, orientation)}</span>
                  </div>
                  <ChevronDown className={`w-3.5 h-3.5 text-zinc-500 transition-transform duration-200 ${showSizeDropdown ? 'rotate-180' : ''}`} />
                </button>
                {showSizeDropdown && (
                  <div className="hidden lg:block absolute z-50 left-0 right-0 mt-1.5 bg-zinc-800/95 backdrop-blur-md border border-zinc-700/50 rounded-xl shadow-2xl shadow-black/40 max-h-64 overflow-y-auto">
                    <div className="p-1.5">
                      <div className="text-[10px] text-zinc-500 uppercase tracking-widest font-semibold px-2.5 py-1.5">A formati</div>
                      {PAPER_FORMATS.filter(f => f.group === 'A').map((f) => (
                        <button
                          key={f.id}
                          onClick={() => { setPaperSize(f.id); setShowSizeDropdown(false); }}
                          className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-all duration-150 ${
                            paperSize === f.id
                              ? 'bg-violet-600 text-white'
                              : 'text-zinc-300 hover:bg-zinc-700/80'
                          }`}
                        >
                          <span className="font-medium">{f.name}</span>
                          <span className={paperSize === f.id ? 'text-violet-200' : 'text-zinc-500'}>{getFormatDimensions(f.id, orientation)}</span>
                        </button>
                      ))}
                      <div className="text-[10px] text-zinc-500 uppercase tracking-widest font-semibold px-2.5 py-1.5 mt-1 border-t border-zinc-700/50 pt-2">B formati</div>
                      {PAPER_FORMATS.filter(f => f.group === 'B').map((f) => (
                        <button
                          key={f.id}
                          onClick={() => { setPaperSize(f.id); setShowSizeDropdown(false); }}
                          className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-all duration-150 ${
                            paperSize === f.id
                              ? 'bg-violet-600 text-white'
                              : 'text-zinc-300 hover:bg-zinc-700/80'
                          }`}
                        >
                          <span className="font-medium">{f.name}</span>
                          <span className={paperSize === f.id ? 'text-violet-200' : 'text-zinc-500'}>{getFormatDimensions(f.id, orientation)}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Divider */}
            <div className="mx-4 h-px bg-gradient-to-r from-transparent via-zinc-700 to-transparent" />

            {/* Elements list */}
            <div className="flex-1 px-4 py-3 min-h-0 overflow-auto">
              <span className="text-[10px] uppercase tracking-widest text-zinc-500 font-semibold mb-2 block">
                Elementi {elements.length > 0 && <span className="text-zinc-600">({elements.length})</span>}
              </span>
              {elements.length === 0 ? (
                <div className="flex items-center justify-center py-8">
                  <p className="text-zinc-600 text-xs text-center">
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
                          ? 'bg-violet-600/15 text-violet-300 ring-1 ring-violet-500/30'
                          : 'text-zinc-300 hover:bg-zinc-800/80'
                      }`}
                    >
                      <button type="button" onClick={() => setSelectedId(el.id)} className="flex flex-1 min-w-0 items-center gap-2.5 text-left">
                      <div className={`w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 ${
                        selectedId === el.id ? 'bg-violet-600/20' : 'bg-zinc-800'
                      }`}>
                        {el.type === 'image' ? (
                          <ImageIcon className="w-3.5 h-3.5" />
                        ) : (
                          <Type className="w-3.5 h-3.5" />
                        )}
                      </div>
                      <span className="truncate flex-1 font-medium">
                        {el.type === 'image' ? `Slika ${idx + 1}` : el.text || 'Tekst'}
                      </span>
                      </button>
                      {selectedId === el.id && (
                        <div className="flex gap-1 flex-shrink-0">
                          {el.type === 'text' && (
                            <button
                              onClick={(e) => { e.stopPropagation(); openTextModal(el.id); }}
                              className="p-1.5 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 text-violet-300 transition-colors"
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
        )}

        {/* Bottom action buttons */}
        <div className="p-3 pb-6 lg:pb-3 space-y-2 border-t border-white/5">
          {/* Selected element actions (poster only) */}
          {selectedId && !isWallpaper && (
            <div className="flex gap-2 mb-1">
              {isSelectedText && (
                <button
                  onClick={() => openTextModal(selectedId)}
                  className="flex-1 py-2.5 px-3 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700/50 text-white rounded-xl font-medium flex items-center justify-center gap-2 transition-all duration-200 text-xs"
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
          {!isWallpaper && (
            <div className="flex gap-2">
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
                className="flex-1 py-2.5 px-3 bg-[#def718] hover:bg-[#ebff64] text-black rounded-xl font-semibold flex items-center justify-center gap-2 transition-all duration-200 text-sm shadow-lg shadow-violet-600/20 disabled:opacity-50 disabled:cursor-not-allowed"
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
                className="flex-1 py-2.5 px-3 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700/50 text-white rounded-xl font-semibold flex items-center justify-center gap-2 transition-all duration-200 text-sm"
              >
                <Type className="w-4 h-4" />
                <span>Tekst</span>
              </button>

              {elements.length > 1 && (
                <button
                  onClick={() => setShowLayersModal(true)}
                  className="py-2.5 px-3 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700/50 text-white rounded-xl font-semibold flex items-center justify-center gap-2 transition-all duration-200 text-sm"
                >
                  <Layers className="w-4 h-4" />
                  <span className="hidden sm:inline">Slojevi</span>
                </button>
              )}
            </div>
          )}

          {/* Upload progress bar (poster mode) */}
          {!isWallpaper && isUploading && uploadProgress > 0 && (
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-zinc-400">Prijenos slike</span>
                <span className="text-[10px] text-violet-300 font-mono font-semibold">{uploadProgress}%</span>
              </div>
              <div className="w-full h-1.5 bg-zinc-700 rounded-full overflow-hidden">
                <div
                  className="h-full bg-violet-500 rounded-full transition-all duration-300 ease-out"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {/* Hidden file input */}
          <input
            ref={fileInputRef}
            type="file"
            accept={isWallpaper ? 'image/*,.pdf,application/pdf' : 'image/*'}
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
            className="bg-zinc-800 rounded-2xl p-6 max-w-md w-full mx-4 border border-zinc-700"
          >
            <div className="text-center">
              <div className="w-16 h-16 bg-green-500/20 rounded-full flex items-center justify-center mx-auto mb-4">
                <Check className="w-8 h-8 text-green-400" />
              </div>
              <h3 className="text-xl font-bold text-white mb-2">Dizajn je sačuvan!</h3>
              <p className="text-zinc-400 mb-6">
                Sačuvajte link da nastavite uređivanje dizajna kasnije.
              </p>
              <div className="bg-zinc-900 rounded-xl p-4 mb-6">
                <div className="flex items-center justify-between gap-4">
                  <a className="min-w-0 break-all text-left text-sm text-violet-300 underline" href={`/studio/print?product=${productType}&code=${designCode}`}>
                    Otvori sačuvani dizajn
                  </a>
                  <button
                    onClick={handleCopyCode}
                    className="p-2 rounded-lg bg-zinc-700 hover:bg-zinc-600 text-white transition-colors"
                    title="Kopiraj link"
                  >
                    <Copy className="w-5 h-5" />
                  </button>
                </div>
              </div>
              <p className="text-sm text-zinc-500 mb-6">Link vrijedi 30 dana.</p>
              <div className="flex gap-3">
                <Button
                  onClick={() => setShowSaveModal(false)}
                  className="flex-1 bg-zinc-700 hover:bg-zinc-600 text-white"
                >
                  Nastavi uređivanje
                </Button>
                <Button
                  onClick={() => {
                    setShowSaveModal(false);
                    handleAddToCart();
                  }}
                  className="flex-1 bg-[#def718] hover:bg-[#ebff64] text-black"
                >
                  Naruči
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
                className="bg-zinc-800 rounded-t-2xl sm:rounded-2xl p-4 sm:p-6 w-full sm:max-w-md sm:mx-4 border-t sm:border border-zinc-700 overflow-y-auto -webkit-overflow-scrolling-touch modal-scroll-content"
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
                  className="p-2 text-zinc-400 hover:text-white hover:bg-zinc-700 rounded-lg transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Text input */}
              <div className="mb-3">
                <textarea
                  value={textForm.content}
                  onChange={(e) => setTextForm((f) => ({ ...f, content: e.target.value }))}
                  className="w-full px-3 py-2 bg-zinc-900 border border-zinc-700 rounded-lg text-white text-sm placeholder-zinc-500 focus:outline-none focus:border-violet-500 resize-none overflow-hidden"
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
                  className="flex-1 min-w-0 px-2 pr-8 py-2 bg-zinc-900 border border-zinc-700 rounded-lg text-white text-sm focus:outline-none focus:border-violet-500"
                >
                  {FONT_OPTIONS.map((font) => (
                    <option key={font.value} value={font.value}>{font.name}</option>
                  ))}
                </select>
                <button
                  onClick={() => setTextForm((f) => ({ ...f, fontWeight: f.fontWeight === 'bold' ? 'normal' : 'bold' }))}
                  className={`p-2.5 rounded-lg transition-colors flex-shrink-0 ${
                    textForm.fontWeight === 'bold'
                      ? 'bg-violet-600 text-white'
                      : 'bg-zinc-700 text-zinc-300 hover:bg-zinc-600'
                  }`}
                  title="Bold"
                >
                  <Bold className="w-5 h-5" />
                </button>
                <button
                  onClick={() => setTextForm((f) => ({ ...f, fontStyle: f.fontStyle === 'italic' ? 'normal' : 'italic' }))}
                  className={`p-2.5 rounded-lg transition-colors flex-shrink-0 ${
                    textForm.fontStyle === 'italic'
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
                    <div className="grid grid-cols-6 gap-1.5 p-2 bg-zinc-900 rounded-lg border border-zinc-700">
                      {COLOR_OPTIONS.map((c) => (
                        <button
                          key={c.value}
                          onClick={() => {
                            setTextForm((f) => ({ ...f, color: c.value }));
                            setShowTextColorPicker(false);
                          }}
                          className={`w-full aspect-square rounded-lg border-2 transition-all ${
                            textForm.color === c.value
                              ? 'border-violet-500 ring-1 ring-violet-500/50 scale-110'
                              : 'border-zinc-600 hover:border-zinc-500'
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
                <label className="text-xs text-zinc-400 block mb-1">Veličina: {textForm.fontSize}px</label>
                <input
                  type="range"
                  min="12"
                  max="120"
                  step="2"
                  value={textForm.fontSize}
                  onChange={(e) => setTextForm((f) => ({ ...f, fontSize: parseInt(e.target.value) }))}
                  className="w-full h-1.5 bg-zinc-600 rounded-full cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:bg-violet-500 [&::-webkit-slider-thumb]:rounded-full"
                />
              </div>

              {/* Preview */}
              <div
                className={`mb-4 p-4 rounded-xl border ${
                  textForm.color === '#000000'
                    ? 'bg-white border-zinc-300'
                    : 'bg-zinc-900 border-zinc-700'
                }`}
              >
                <p className={`text-xs mb-2 ${textForm.color === '#000000' ? 'text-zinc-600' : 'text-zinc-500'}`}>Pregled:</p>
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
                className="w-full py-3 px-4 bg-violet-600 hover:bg-violet-700 disabled:opacity-40 text-white rounded-xl font-medium transition-colors"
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
              className="bg-zinc-800 rounded-t-2xl sm:rounded-2xl p-4 sm:p-6 w-full sm:max-w-sm sm:mx-4 border-t sm:border border-zinc-700"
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
                  className="p-2 text-zinc-400 hover:text-white hover:bg-zinc-700 rounded-lg transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <p className="text-xs text-zinc-500 mb-3">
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
                          ? 'opacity-50 bg-zinc-700/50'
                          : isDropTarget
                          ? 'ring-2 ring-violet-500 bg-violet-500/10'
                          : selectedId === el.id
                          ? 'bg-violet-600/20 border border-violet-500/30'
                          : 'bg-zinc-700/30 border border-transparent hover:bg-zinc-700/50'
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
                        <GripVertical className="w-4 h-4 text-zinc-500" />
                      </div>

                      {/* Icon + label */}
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        {el.type === 'image' ? (
                          <ImageIcon className="w-4 h-4 text-violet-400 flex-shrink-0" />
                        ) : (
                          <Type className="w-4 h-4 text-blue-400 flex-shrink-0" />
                        )}
                        <span className="text-sm text-zinc-300 truncate">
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
                          className="p-1 text-zinc-400 hover:text-white disabled:opacity-20 rounded transition-colors"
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
                          className="p-1 text-zinc-400 hover:text-white disabled:opacity-20 rounded transition-colors"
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
                className="w-full py-3 px-4 bg-[#def718] hover:bg-[#ebff64] text-black rounded-xl font-medium transition-colors"
              >
                Gotovo
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ===== MOBILE SIZE PICKER MODAL ===== */}
      {!isWallpaper && (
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
              className="w-full max-h-[75vh] bg-zinc-800 rounded-t-2xl border-t border-zinc-600 flex flex-col"
            >
              {/* Handle bar + Header — drag zone */}
              <div
                onPointerDown={(e) => sizeDragControls.start(e)}
                className="flex-shrink-0 cursor-grab active:cursor-grabbing"
                style={{ touchAction: 'none' }}
              >
                <div className="flex justify-center pt-3 pb-1">
                  <div className="w-10 h-1 bg-zinc-600 rounded-full" />
                </div>
                <div className="flex items-center justify-between px-4 pb-3 border-b border-zinc-700">
                  <h3 className="text-white font-semibold text-base">Veličina platna</h3>
                  <button
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setShowSizeDropdown(false)}
                    className="p-1.5 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-700"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Scrollable format list */}
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3" style={{ WebkitOverflowScrolling: 'touch' }}>
                {/* A Formats */}
                <div className="mb-4">
                  <div className="text-xs text-zinc-500 uppercase tracking-wider font-semibold mb-2">A formati</div>
                  <div className="grid grid-cols-2">
                    {PAPER_FORMATS.filter(f => f.group === 'A').map((f) => (
                      <button
                        key={f.id}
                        onClick={() => { setPaperSize(f.id); setShowSizeDropdown(false); }}
                        className={`flex flex-col items-start px-3 py-2.5 m-[3px] rounded-xl text-left transition-colors ${
                          paperSize === f.id
                            ? 'bg-violet-600 text-white'
                            : 'bg-zinc-700/60 text-zinc-300 active:bg-zinc-600'
                        }`}
                      >
                        <span className="font-bold text-sm">{f.name}</span>
                        <span className={`text-[11px] mt-0.5 ${paperSize === f.id ? 'text-violet-200' : 'text-zinc-500'}`}>
                          {getFormatDimensions(f.id, orientation)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* B Formats */}
                <div>
                  <div className="text-xs text-zinc-500 uppercase tracking-wider font-semibold mb-2">B formati</div>
                  <div className="grid grid-cols-2">
                    {PAPER_FORMATS.filter(f => f.group === 'B').map((f) => (
                      <button
                        key={f.id}
                        onClick={() => { setPaperSize(f.id); setShowSizeDropdown(false); }}
                        className={`flex flex-col items-start px-3 py-2.5 m-[3px] rounded-xl text-left transition-colors ${
                          paperSize === f.id
                            ? 'bg-violet-600 text-white'
                            : 'bg-zinc-700/60 text-zinc-300 active:bg-zinc-600'
                        }`}
                      >
                        <span className="font-bold text-sm">{f.name}</span>
                        <span className={`text-[11px] mt-0.5 ${paperSize === f.id ? 'text-violet-200' : 'text-zinc-500'}`}>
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
      )}

      {/* ===== WALLPAPER ONBOARDING (dimensions first) ===== */}
      <AnimatePresence>
        {showWallpaperOnboarding && isWallpaper && (
          <motion.div
            data-testid="wallpaper-onboarding"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[250] flex items-center justify-center bg-black/70 backdrop-blur-sm px-4"
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-2xl border border-zinc-600 bg-zinc-800 shadow-2xl overflow-hidden"
            >
              <div className="px-5 py-4 border-b border-zinc-700">
                <h3 className="text-white font-semibold text-lg">Tapeta — kratki vodič</h3>
                <p className="text-zinc-400 text-sm mt-1 leading-relaxed">
                  Prvo dimenzije zida, zatim slika — tako su pregled i narudžba usklađeni s vašim prostorom.
                </p>
              </div>
              <div className="px-5 py-4 space-y-3 text-sm text-zinc-300">
                <p className="flex gap-2">
                  <span className="text-violet-400 font-bold">1.</span>
                  Unesite širinu i visinu zida u centimetrima (potrebno prije učitavanja slike).
                </p>
                <p className="flex gap-2">
                  <span className="text-violet-400 font-bold">2.</span>
                  Učitajte sliku. Ako je premala za tu veličinu zida, dobićete jasno upozorenje.
                </p>
                <p className="flex gap-2">
                  <span className="text-violet-400 font-bold">3.</span>
                  Izaberite Mural ili Ponavljanje, prilagodite prikaz i provjerite kvalitet prije narudžbe.
                </p>
              </div>
              <div className="px-5 pb-2 space-y-3">
                <div>
                  <label className="text-zinc-400 text-xs block mb-1">Širina zida (cm)</label>
                  <input
                    type="number"
                    min={WALL_MIN_CM}
                    max={WALL_MAX_CM}
                    value={onboardWidthInput}
                    onChange={(e) => setOnboardWidthInput(e.target.value)}
                    className="w-full px-3 py-2.5 bg-zinc-700 border border-zinc-600 rounded-xl text-white text-sm focus:outline-none focus:border-violet-500"
                  />
                </div>
                <div>
                  <label className="text-zinc-400 text-xs block mb-1">Visina zida (cm)</label>
                  <input
                    type="number"
                    min={WALL_MIN_CM}
                    max={WALL_MAX_CM}
                    value={onboardHeightInput}
                    onChange={(e) => setOnboardHeightInput(e.target.value)}
                    className="w-full px-3 py-2.5 bg-zinc-700 border border-zinc-600 rounded-xl text-white text-sm focus:outline-none focus:border-violet-500"
                  />
                </div>
              </div>
              <div className="px-5 pb-5 pt-2">
                <button
                  type="button"
                  disabled={!onboardingDimsValid}
                  onClick={() => {
                    const w = Math.max(WALL_MIN_CM, Math.min(WALL_MAX_CM, parseInt(onboardWidthInput, 10)));
                    const h = Math.max(WALL_MIN_CM, Math.min(WALL_MAX_CM, parseInt(onboardHeightInput, 10)));
                    setWallpaperWidth(w);
                    setWallpaperHeight(h);
                    setWidthInput(String(w));
                    setHeightInput(String(h));
                    setWallpaperDimsConfirmed(true);
                    setShowWallpaperOnboarding(false);
                  }}
                  className="w-full py-3 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-semibold text-sm transition-colors"
                >
                  Nastavi
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ===== WALLPAPER DIMENSIONS MODAL ===== */}
      <AnimatePresence>
        {showDimsModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm px-4"
            style={{
              height: keyboardHeight > 0 ? `${viewportHeight}px` : '100%',
            }}
            onClick={() => setShowDimsModal(false)}
          >
            <div className="w-full h-full flex items-end sm:items-center justify-center">
              <motion.div
                initial={{ opacity: 0, y: 60 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 60 }}
                transition={{ type: 'spring', damping: 25, stiffness: 300 }}
                onClick={(e) => e.stopPropagation()}
                className="w-full sm:max-w-sm bg-zinc-800 rounded-t-2xl sm:rounded-2xl border-t sm:border border-zinc-600 shadow-2xl overflow-hidden modal-scroll-content"
              >
              {/* Header */}
              <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-700">
                <h3 className="text-white font-semibold text-base">Dimenzije tapete</h3>
                <button
                  onClick={() => setShowDimsModal(false)}
                  className="p-1.5 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Inputs */}
              <div className="px-5 py-5 space-y-4">
                <div>
                  <label className="text-zinc-400 text-xs block mb-1.5">Širina (cm)</label>
                  <input
                    type="number"
                    min="50"
                    max={WALL_MAX_CM}
                    value={widthInput}
                    onChange={(e) => setWidthInput(e.target.value)}
                    className="w-full px-3 py-2.5 bg-zinc-700 border border-zinc-600 rounded-xl text-white text-sm focus:outline-none focus:border-violet-500 focus:ring-1 focus:ring-violet-500"
                    autoFocus
                  />
                </div>
                <div>
                  <label className="text-zinc-400 text-xs block mb-1.5">Visina (cm)</label>
                  <input
                    type="number"
                    min="50"
                    max={WALL_MAX_CM}
                    value={heightInput}
                    onChange={(e) => setHeightInput(e.target.value)}
                    className="w-full px-3 py-2.5 bg-zinc-700 border border-zinc-600 rounded-xl text-white text-sm focus:outline-none focus:border-violet-500 focus:ring-1 focus:ring-violet-500"
                  />
                </div>
                {wallpaperMode === 'mural' && muralMaxDims && (
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Za najoštriji mogući rezultat idealan je zid do otprilike{' '}
                    <span className="text-violet-400 font-medium">
                      {muralMaxDims.width} × {muralMaxDims.height} cm
                    </span>
                    .
                  </p>
                )}
              </div>

              {/* Save button */}
              <div className="px-5 pb-5">
                <button
                  onClick={() => {
                    const w = Math.max(WALL_MIN_CM, Math.min(WALL_MAX_CM, parseInt(widthInput, 10) || WALL_MIN_CM));
                    const h = Math.max(WALL_MIN_CM, Math.min(WALL_MAX_CM, parseInt(heightInput, 10) || WALL_MIN_CM));
                    setWallpaperWidth(w);
                    setWallpaperHeight(h);
                    setWidthInput(String(w));
                    setHeightInput(String(h));
                    setOnboardWidthInput(String(w));
                    setOnboardHeightInput(String(h));
                    setWallpaperDimsConfirmed(true);
                    setShowDimsModal(false);
                  }}
                  className="w-full py-2.5 rounded-xl bg-[#def718] hover:bg-[#ebff64] text-black font-semibold text-sm transition-colors"
                >
                  Sačuvaj
                </button>
              </div>
            </motion.div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Help modal for wallpaper */}
      <AnimatePresence>
        {showHelpModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 backdrop-blur-sm px-4"
            onClick={() => setShowHelpModal(false)}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm bg-zinc-800 rounded-2xl border border-zinc-600 shadow-2xl overflow-hidden"
            >
              {/* Header */}
              <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-700">
                <h3 className="text-white font-semibold text-base">Kako koristiti editor</h3>
                <button
                  onClick={() => setShowHelpModal(false)}
                  className="p-1.5 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Steps */}
              <div className="px-5 py-5 space-y-3 max-h-[60vh] overflow-auto">
                <div className="flex gap-3">
                  <span className="flex-shrink-0 w-6 h-6 bg-violet-600 text-white rounded-full flex items-center justify-center text-xs font-bold">1</span>
                  <p className="text-zinc-300 text-sm">Unesite <strong className="text-white">dimenzije zida</strong> (širina × visina u cm) — to određuje omjer pregleda i štampu.</p>
                </div>
                <div className="flex gap-3">
                  <span className="flex-shrink-0 w-6 h-6 bg-violet-600 text-white rounded-full flex items-center justify-center text-xs font-bold">2</span>
                  <p className="text-zinc-300 text-sm">
                    Učitajte sliku, <strong className="text-white">SVG</strong> ili{' '}
                    <strong className="text-white">PDF</strong> (za PDF se koristi samo prva stranica). Veći PDF može
                    duže učitati pregled. Provjerite upozorenje ako je rezolucija premala za zid.
                  </p>
                </div>
                <div className="flex gap-3">
                  <span className="flex-shrink-0 w-6 h-6 bg-violet-600 text-white rounded-full flex items-center justify-center text-xs font-bold">3</span>
                  <p className="text-zinc-300 text-sm">Izaberite <strong className="text-white">Ponavljanje</strong> ili <strong className="text-white">Mural</strong>; u Mural modu pomjerite sliku i koristite zum (1×–2×).</p>
                </div>
                <div className="flex gap-3">
                  <span className="flex-shrink-0 w-6 h-6 bg-violet-600 text-white rounded-full flex items-center justify-center text-xs font-bold">4</span>
                  <p className="text-zinc-300 text-sm">Pregledajte prije narudžbe, zatim <strong className="text-white">Sačuvaj</strong> ili <strong className="text-white">Naruči</strong>.</p>
                </div>
              </div>

              {/* Close button */}
              <div className="px-5 pb-5">
                <button
                  onClick={() => setShowHelpModal(false)}
                  className="w-full py-2.5 rounded-xl bg-[#def718] hover:bg-[#ebff64] text-black font-semibold text-sm transition-colors"
                >
                  Razumijem
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
