'use client';

import { drawLighterWrap } from '@/lib/lighter-wrap';
import { surfaceAspect, drawPrintZone, previewWindow, horizontalPrintBounds, mugFrontViewScale } from '@/lib/mug-print';
import React, { Suspense, useRef, useState, useEffect, useMemo, useCallback, forwardRef, useImperativeHandle, useReducer, Component, ErrorInfo, ReactNode } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, Html, useProgress, Center } from '@react-three/drei';
import { EDITOR_TEXTURE_PREVIEW_SIZE } from '@/editors/gift/editor-model-constants';
import { toPreviewGarmentColor } from '@/editors/gift/garment-colors';
import { isSafari } from '@/editors/gift/browser';
import { buildModelLoadChain } from '@/editors/gift/editor-shirt-model';
import { useGltfSceneChain } from '@/editors/gift/load-gltf-scene';
import {
  classifyDecalImageError,
  logEditorModelError,
  userMessageForDecalWarning,
  type ClassifiedEditorError,
} from '@/editors/gift/editor-model-errors';
import { EditorModelFatalFallback } from '@/editors/gift/EditorModelFatalFallback';
import * as THREE from 'three';
import { Loader2, AlertTriangle } from 'lucide-react';

export { EDITOR_TEXTURE_PREVIEW_SIZE };

// Error boundary for catching 3D loading errors
interface ErrorBoundaryState {
  hasError: boolean;
}

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback: ReactNode;
  onError?: () => void;
}

class ModelErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(_: Error): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.warn('3D Model loading error:', error.message);
    this.props.onError?.();
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

interface DecalConfig {
  texture: string | null;
  position: { x: number; y: number }; // 0-100 grid position
  scale: number;
  rotation: number;
  area?: 'front' | 'brim' | 'back' | 'rightSleeve' | 'leftSleeve';
}

interface TextConfig {
  id: string;
  content: string;
  position: { x: number; y: number }; // 0-100 grid position
  fontSize: number;
  fontFamily: string;
  fontWeight: 'normal' | 'bold';
  fontStyle: 'normal' | 'italic';
  color: string;
  area: 'front' | 'brim' | 'back';
}

interface ModelWithDecalProps {
  scene: THREE.Object3D;
  modelPath: string;
  onDecalImageError?: (error: ClassifiedEditorError) => void;
  color?: string;
  autoRotate?: boolean;
  rotationSpeed?: number;
  dragRotate?: boolean;
  rotationRef?: React.MutableRefObject<{ x: number; y: number }>;
  targetRotation?: { x: number; y: number; key?: string };
  initialRotation?: { x: number; y: number };
  decals?: DecalConfig[];
  texts?: TextConfig[];
  onSceneReady?: (scene: THREE.Object3D) => void;
  onBoundsReady?: (radius: number) => void;
  texturePreviewSize?: number;
  isDragging?: boolean;
}

// Export handle type for external use
export interface EditorModelViewerHandle {
  exportPreviewImages: () => Promise<Array<{ name: string; dataUrl: string }>>;
  exportPrintZones: () => Promise<Array<{ name: string; dataUrl: string; widthCm: number; heightCm: number }>>;
}

// UV bounding boxes for print areas (uMin, vMin, uMax, vMax) in 0-1 UV space
// Different models have different UV layouts
const MODEL_UV_PRINT_AREAS: Record<string, Record<string, { uMin: number; vMin: number; uMax: number; vMax: number }>> = {
  '/gift/models/shirt.glb': {
    'front':       { uMin: 0.1804, vMin: 0.5036, uMax: 0.4663, vMax: 0.8460 },
    'back':        { uMin: 0.6499, vMin: 0.4786, uMax: 0.9318, vMax: 0.8380 },
    'rightSleeve': { uMin: 0.7334, vMin: 0.2417, uMax: 0.8820, vMax: 0.3640 },
    'leftSleeve':  { uMin: 0.1466, vMin: 0.2134, uMax: 0.2915, vMax: 0.3403 },
  },
  '/shirt/scene.gltf': {
    'front':       { uMin: 0.1804, vMin: 0.5036, uMax: 0.4663, vMax: 0.8460 },
    'back':        { uMin: 0.6499, vMin: 0.4786, uMax: 0.9318, vMax: 0.8380 },
    'rightSleeve': { uMin: 0.7334, vMin: 0.2417, uMax: 0.8820, vMax: 0.3640 },
    'leftSleeve':  { uMin: 0.1466, vMin: 0.2134, uMax: 0.2915, vMax: 0.3403 },
  },
  '/gift/models/badge.glb': {
    'front':       { uMin: 0.03, vMin: 0.03, uMax: 0.97, vMax: 0.97 },
  },
  '/gift/models/cup.glb': {
    'front':       { uMin: 0.375, vMin: 0.32103097438812256, uMax: 0.625, vMax: 0.6652200222015381 },
  },
  '/gift/models/lighter.glb': {
    'front':       { uMin: 0.0036730000283569098, vMin: 0.25281697511672974, uMax: 0.9981309771537781, vMax: 0.9391890168190002 },
  },
  '/gift/models/cap.glb': {
    'front':       { uMin: 0.10, vMin: 0.68, uMax: 0.40, vMax: 0.82 },
    brim: { uMin: 0.5645, vMin: 0.145, uMax: 0.9355, vMax: 0.355 },
  },
  '/gift/models/pen.glb': {
    'front':       { uMin: 0.10543300211429596, vMin: 0.05636197328567505, uMax: 0.3930619955062866, vMax: 0.8954920172691345 },
  },
  '/gift/models/bag.glb': {
    'front':       { uMin: 0.3649, vMin: 0.6563, uMax: 0.6323, vMax: 0.9684 },
    'back':        { uMin: 0.0381, vMin: 0.6552, uMax: 0.3055, vMax: 0.9673 },
  },
  '/gift/models/hoodie.glb': {
    'front':       { uMin: 0.1951, vMin: 0.6065, uMax: 0.3583, vMax: 0.7717 },
    'back':        { uMin: 0.5662, vMin: 0.5974, uMax: 0.7790, vMax: 0.8134 },
    'leftSleeve':  { uMin: 0.3875, vMin: 0.1365, uMax: 0.4695, vMax: 0.1904 },
    'rightSleeve': { uMin: 0.5134, vMin: 0.1265, uMax: 0.5902, vMax: 0.1809 },
  },
  '/badge/scene.gltf': {
    'front': { uMin: 0.03, vMin: 0.03, uMax: 0.97, vMax: 0.97 },
  },
  '/cup/scene.gltf': {
    'front': { uMin: 0.375, vMin: 0.32103097438812256, uMax: 0.625, vMax: 0.6652200222015381 },
  },
  '/lighter/scene.gltf': {
    'front': { uMin: 0.0036730000283569098, vMin: 0.25281697511672974, uMax: 0.9981309771537781, vMax: 0.9391890168190002 },
  },
  '/cap/scene.gltf': {
    'front': { uMin: 0.10, vMin: 0.68, uMax: 0.40, vMax: 0.82 },
    brim: { uMin: 0.5645, vMin: 0.145, uMax: 0.9355, vMax: 0.355 },
  },
  '/pen/scene.gltf': {
    'front': { uMin: 0.10543300211429596, vMin: 0.05636197328567505, uMax: 0.3930619955062866, vMax: 0.8954920172691345 },
  },
  '/bag/scene.gltf': {
    'front': { uMin: 0.3649, vMin: 0.6563, uMax: 0.6323, vMax: 0.9684 },
    'back': { uMin: 0.0381, vMin: 0.6552, uMax: 0.3055, vMax: 0.9673 },
  },
  '/hoodie/scene.gltf': {
    'front': { uMin: 0.1951, vMin: 0.6065, uMax: 0.3583, vMax: 0.7717 },
    'back': { uMin: 0.5662, vMin: 0.5974, uMax: 0.7790, vMax: 0.8134 },
    'leftSleeve': { uMin: 0.3875, vMin: 0.1365, uMax: 0.4695, vMax: 0.1904 },
    'rightSleeve': { uMin: 0.5134, vMin: 0.1265, uMax: 0.5902, vMax: 0.1809 },
  },
};

// Default fallback for models without specific UV mapping
const DEFAULT_UV_PRINT_AREA = { uMin: 0.1, vMin: 0.1, uMax: 0.9, vMax: 0.9 };

// Per-model per-area flip overrides for UV orientation.
// Default behaviour (when not listed here) is { flipX: false, flipY: true } — vertical flip only.
// Set flipX / flipY to control how the decal/text is drawn in each print area.
const MODEL_UV_FLIP: Record<string, Record<string, { flipX: boolean; flipY: boolean }>> = {
  '/gift/models/badge.glb': { front: { flipX: false, flipY: false } },
  '/badge/scene.gltf': { front: { flipX: false, flipY: false } },
  '/gift/models/cap.glb': { front: { flipX: false, flipY: false }, brim: { flipX: false, flipY: false } },
  '/cap/scene.gltf': { front: { flipX: false, flipY: false }, brim: { flipX: false, flipY: false } },
  // On the front of the pen, increasing U moves left and increasing atlas Y moves down.
  '/gift/models/pen.glb': { front: { flipX: true, flipY: false } },
  '/pen/scene.gltf': { front: { flipX: true, flipY: false } },
  '/bag/scene.gltf': {
    'front': { flipX: true, flipY: false },
  },
  '/gift/models/bag.glb': {
    'front': { flipX: true, flipY: false },
  },
};

const DEFAULT_FLIP = { flipX: false, flipY: true };

// Per-model per-area extra rotation (in radians) applied when drawing decals/text.
// Use this when a UV island is oriented differently from the model surface (e.g. sleeves).
const MODEL_UV_EXTRA_ROTATION: Record<string, Record<string, number>> = {
  '/hoodie/scene.gltf': {
    'leftSleeve': Math.PI / 2,
    'rightSleeve': -Math.PI / 2,
  },
  '/gift/models/hoodie.glb': {
    'leftSleeve': Math.PI / 2,
    'rightSleeve': -Math.PI / 2,
  },
};

// Per-model per-area position remapping to correct drag direction when UV is rotated.
// swapXY: swap x/y axes, invertX/invertY: invert after swap.
interface PositionRemap { swapXY: boolean; invertX: boolean; invertY: boolean }
const MODEL_UV_POSITION_REMAP: Record<string, Record<string, PositionRemap>> = {
  '/hoodie/scene.gltf': {
    'leftSleeve': { swapXY: true, invertX: true, invertY: false },
    'rightSleeve': { swapXY: true, invertX: false, invertY: true },
  },
  '/gift/models/hoodie.glb': {
    'leftSleeve': { swapXY: true, invertX: true, invertY: false },
    'rightSleeve': { swapXY: true, invertX: false, invertY: true },
  },
};

// Models where the non-print area should have a different color than the base color
// backgroundColor is the color for the rest of the model, baseColor goes to print area
const MODEL_BACKGROUND_COLORS: Record<string, string> = {
  '/lighter/scene.gltf': '#808080',
  '/gift/models/lighter.glb': '#808080',
};

function resolveModelKey(modelPath: string): string {
  if (MODEL_UV_PRINT_AREAS[modelPath]) return modelPath
  if (modelPath.includes('hoodie')) return '/hoodie/scene.gltf'
  if (modelPath.includes('bag')) return '/bag/scene.gltf'
  if (modelPath.includes('cap')) return '/cap/scene.gltf'
  if (modelPath.includes('cup')) return '/cup/scene.gltf'
  if (modelPath.includes('lighter')) return '/lighter/scene.gltf'
  if (modelPath.includes('pen')) return '/pen/scene.gltf'
  if (modelPath.includes('badge')) return '/badge/scene.gltf'
  return '/shirt/scene.gltf'
}


// Per-area print dimensions (cm)
const PRINT_ZONE_DIMENSIONS_CM: Record<string, { widthCm: number; heightCm: number }> = {
  brim: { widthCm: 10.6, heightCm: 6 },
  front:       { widthCm: 38, heightCm: 60 },
  back:        { widthCm: 38, heightCm: 60 },
  leftSleeve:  { widthCm: 5,  heightCm: 10 },
  rightSleeve: { widthCm: 5,  heightCm: 10 },
};

// Rotations to face each area for preview capture
const PREVIEW_CAPTURE_ROTATIONS: Record<string, { x: number; y: number }> = {
  brim: { x: 1, y: 0 },
  front:       { x: 0.08,  y: -0.35 },
  back:        { x: 0.08,  y: Math.PI + 0.35 },
  leftSleeve:  { x: 0.12,  y: Math.PI / 2 - 0.28 },
  rightSleeve: { x: 0.12,  y: -Math.PI / 2 + 0.28 },
};

const PREVIEW_EXPORT_PIXEL_SCALE = 2.5;
const PRINT_EXPORT_DPI = 300;
const PRINT_ATLAS_SOURCE_SIZE = 2048;

function lerpAngle(from: number, to: number, t: number): number {
  let delta = to - from;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return from + delta * t;
}

function angleDistance(from: number, to: number): number {
  let delta = to - from;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return Math.abs(delta);
}

// Creates a canvas texture with multiple decals and texts baked at correct UV positions
function useDecalTexture(
  decals: DecalConfig[] | undefined,
  texts: TextConfig[] | undefined,
  baseColor: string,
  modelPath: string,
  texturePreviewSize: number = EDITOR_TEXTURE_PREVIEW_SIZE,
  onDecalImageError?: (error: ClassifiedEditorError) => void
): THREE.CanvasTexture | null {
  const modelKey = resolveModelKey(modelPath);
  const mugArea = surfaceAspect(modelKey) !== 1 ? MODEL_UV_PRINT_AREAS[modelKey]?.front : undefined;
  const { x, y, offsetX, offsetY } = previewWindow(mugArea);
  const previewSize = mugArea ? texturePreviewSize * 2 : texturePreviewSize;
  const textureRef = useRef<THREE.CanvasTexture | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imagesRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const [imagesLoaded, setImagesLoaded] = useState(0);
  const [, commitTextureToReact] = useReducer((n: number) => n + 1, 0);
  const invalidate = useThree((s) => s.invalidate);
  const lastDecalsDepsRef = useRef<string | null>(null);

  const decalsDeps = useMemo(() => {
    if (!decals) return '';
    return decals.map(d =>
      `${d.area}:${d.texture}:${d.position.x}:${d.position.y}:${d.scale}:${d.rotation}`
    ).join('|');
  }, [decals]);

  const textsDeps = useMemo(() => {
    if (!texts) return '';
    return texts.map(t =>
      `${t.area}:${t.content}:${t.position.x}:${t.position.y}:${t.fontSize}:${t.fontFamily}:${t.fontWeight}:${t.fontStyle}:${t.color}`
    ).join('|');
  }, [texts]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (!canvasRef.current) {
      canvasRef.current = document.createElement('canvas');
    }
    canvasRef.current.width = previewSize;
    canvasRef.current.height = previewSize;
    if (!textureRef.current) {
      textureRef.current = new THREE.CanvasTexture(canvasRef.current);
      textureRef.current.flipY = false;
      textureRef.current.colorSpace = THREE.SRGBColorSpace;
      commitTextureToReact();
    } else {
      textureRef.current.needsUpdate = true;
    }
    textureRef.current.repeat.set(x, y);
    textureRef.current.offset.set(offsetX, offsetY);
  }, [previewSize, x, y, offsetX, offsetY]);

  useEffect(() => {
    if (lastDecalsDepsRef.current === decalsDeps) return;
    lastDecalsDepsRef.current = decalsDeps;

    if (!decals || decals.length === 0) {
      imagesRef.current.clear();
      setImagesLoaded((tick) => tick + 1);
      return;
    }

    const texturesToLoad = decals
      .filter(d => d.texture)
      .map(d => ({ area: d.area || 'front', texture: d.texture! }));

    let pending = 0;
    const bumpLoaded = () => setImagesLoaded(Date.now());

    texturesToLoad.forEach(({ area, texture }) => {
      const existingImg = imagesRef.current.get(area);
      if (existingImg && existingImg.src === texture) {
        if (existingImg.complete && existingImg.naturalWidth > 0) {
          bumpLoaded();
        }
        return;
      }

      pending += 1;
      const img = new Image();
      const isInline = texture.startsWith('data:') || texture.startsWith('blob:');
      if (!isInline) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => {
        imagesRef.current.set(area, img);
        bumpLoaded();
      };
      img.onerror = () => {
        const classified = classifyDecalImageError(texture, 'Decal image failed to load');
        logEditorModelError(classified, 'decal-image');
        onDecalImageError?.(classified);
        bumpLoaded();
      };
      img.src = texture;
    });

    if (pending === 0 && texturesToLoad.length > 0) {
      bumpLoaded();
    }

    const activeAreas = new Set(texturesToLoad.map(t => t.area));
    imagesRef.current.forEach((_, area) => {
      if (!activeAreas.has(area as 'front' | 'brim' | 'back' | 'rightSleeve' | 'leftSleeve')) {
        imagesRef.current.delete(area);
      }
    });
  }, [decalsDeps, decals, onDecalImageError]);

  useEffect(() => {
    if (!canvasRef.current || !textureRef.current) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(x, 0, 0, y, offsetX * previewSize, offsetY * previewSize);
    ctx.imageSmoothingQuality = "high";
    const backgroundOverride = MODEL_BACKGROUND_COLORS[modelKey];

    ctx.fillStyle = backgroundOverride || baseColor;
    ctx.fillRect(0, 0, previewSize, previewSize);

    if (backgroundOverride) {
      const modelAreas = MODEL_UV_PRINT_AREAS[modelKey];
      if (modelAreas) {
        Object.values(modelAreas).forEach(area => {
          const pixelLeft = area.uMin * previewSize;
          const pixelTop = (1 - area.vMax) * previewSize;
          const pixelWidth = (area.uMax - area.uMin) * previewSize;
          const pixelHeight = (area.vMax - area.vMin) * previewSize;
          ctx.fillStyle = baseColor;
          ctx.fillRect(pixelLeft, pixelTop, pixelWidth, pixelHeight);
        });
      }
    }

    const drawArtwork = () => {
      // Draw all decals
      if (decals) {
        decals.forEach(decal => {
          const area = decal.area || 'front';
          const img = imagesRef.current.get(area);
          if (img && decal.texture) {
            drawDecalToCanvas(ctx, img, decal, modelPath, true);
          }
        });
      }

      // Draw all texts
      if (texts) {
        texts.forEach(text => {
          drawTextToCanvas(ctx, text, modelPath);
        });
      }
    };
    if (modelKey.includes('/lighter/') || modelKey.endsWith('/lighter.glb')) {
      drawLighterWrap(ctx, MODEL_UV_PRINT_AREAS[modelKey].front, previewSize, drawArtwork);
    } else {
      drawArtwork();
    }

    textureRef.current.needsUpdate = true;
    invalidate();
  }, [decalsDeps, textsDeps, baseColor, imagesLoaded, modelPath, previewSize, x, y, offsetX, offsetY, modelKey, invalidate]);

  return textureRef.current;
}

// Draw the decal image onto the canvas at the correct UV position
function drawDecalToCanvas(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  decal: DecalConfig,
  modelPath: string,
  frontView = false
) {
  const canvas = ctx.canvas;

  // Get the UV bounds for the selected area based on model
  const modelKey = resolveModelKey(modelPath);
  const modelAreas = MODEL_UV_PRINT_AREAS[modelKey] || MODEL_UV_PRINT_AREAS['/shirt/scene.gltf'];
  const area = modelAreas[decal.area || 'front'] || DEFAULT_UV_PRINT_AREA;
  
  // Convert UV bounds to pixel coordinates
  const uvWidth = area.uMax - area.uMin;
  const uvHeight = area.vMax - area.vMin;
  
  const pixelLeft = area.uMin * canvas.width;
  const pixelTop = (1 - area.vMax) * canvas.height; // Flip V for canvas (0,0 is top-left)
  const pixelWidth = uvWidth * canvas.width;
  const pixelHeight = uvHeight * canvas.height;

  // Determine flip behaviour for this model + area
  const areaKey = decal.area || 'front';
  const flip = MODEL_UV_FLIP[modelKey]?.[areaKey] ?? DEFAULT_FLIP;

  // Remap position for rotated UV areas (e.g. sleeves)
  const remap = MODEL_UV_POSITION_REMAP[modelKey]?.[areaKey];
  let posX = decal.position.x;
  let posY = decal.position.y;
  if (remap) {
    const origX = posX, origY = posY;
    if (remap.swapXY) { posX = origY; posY = origX; }
    if (remap.invertX) posX = 100 - posX;
    if (remap.invertY) posY = 100 - posY;
  }

  // Map the 0-100 grid position to position within the print area
  const normalizedX = flip.flipX
    ? 1 - (posX / 100)    // Mirror X
    : posX / 100;
  const normalizedY = flip.flipY
    ? 1 - (posY / 100)    // Mirror Y (default for most models)
    : posY / 100;

  // Calculate decal size based on scale (base size is 40% of print area)
  const baseDecalSize = Math.min(pixelWidth, pixelHeight) * 0.4;
  const decalSize = baseDecalSize * decal.scale;

  const scaleX = flip.flipX ? -1 : 1;
  const scaleY = flip.flipY ? -1 : 1;
  const correction = Math.sqrt(surfaceAspect(modelKey));

  const extraRotation = MODEL_UV_EXTRA_ROTATION[modelKey]?.[areaKey] ?? 0;
  const angle = -(decal.rotation * Math.PI) / 180 + extraRotation;
  
  // Maintain aspect ratio
  const aspectRatio = img.width / img.height;
  let drawWidth = decalSize;
  let drawHeight = decalSize;
  if (aspectRatio > 1) {
    drawHeight = decalSize / aspectRatio;
  } else {
    drawWidth = decalSize * aspectRatio;
  }
  
  const horizontalSpan = Math.abs(drawWidth * Math.cos(angle)) + Math.abs(drawHeight * Math.sin(angle));
  const projection = frontView && correction !== 1
    ? mugFrontViewScale(horizontalSpan / (canvas.width * correction))
    : 1;
  const bounds = horizontalPrintBounds(modelKey, pixelLeft, pixelWidth, normalizedX,
    horizontalSpan * (correction === 1 ? 1 : mugFrontViewScale(horizontalSpan / (canvas.width * correction))) / correction);
  ctx.save();
  ctx.beginPath();
  ctx.rect(bounds.left, pixelTop, bounds.width, pixelHeight);
  ctx.clip();
  ctx.translate(bounds.center, pixelTop + normalizedY * pixelHeight);
  ctx.scale(scaleX * projection / correction, scaleY * correction);
  ctx.rotate(angle);
  ctx.drawImage(img, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
  ctx.restore();
}

// Draw text onto the canvas at the correct UV position
function drawTextToCanvas(
  ctx: CanvasRenderingContext2D,
  text: TextConfig,
  modelPath: string
) {
  const canvas = ctx.canvas;

  // Get the UV bounds for the selected area based on model
  const modelKey = resolveModelKey(modelPath);
  const modelAreas = MODEL_UV_PRINT_AREAS[modelKey] || MODEL_UV_PRINT_AREAS['/shirt/scene.gltf'];
  const area = modelAreas[text.area] || DEFAULT_UV_PRINT_AREA;
  
  // Convert UV bounds to pixel coordinates
  const uvWidth = area.uMax - area.uMin;
  const uvHeight = area.vMax - area.vMin;
  
  const pixelLeft = area.uMin * canvas.width;
  const pixelTop = (1 - area.vMax) * canvas.height;
  const pixelWidth = uvWidth * canvas.width;
  const pixelHeight = uvHeight * canvas.height;

  // Determine flip behaviour for this model + area
  const flip = MODEL_UV_FLIP[modelKey]?.[text.area] ?? DEFAULT_FLIP;

  const remap = MODEL_UV_POSITION_REMAP[modelKey]?.[text.area];
  let posX = text.position.x;
  let posY = text.position.y;
  if (remap) {
    const origX = posX, origY = posY;
    if (remap.swapXY) { posX = origY; posY = origX; }
    if (remap.invertX) posX = 100 - posX;
    if (remap.invertY) posY = 100 - posY;
  }

  // Map the 0-100 grid position to position within the print area
  const normalizedX = flip.flipX
    ? 1 - (posX / 100)
    : posX / 100;
  const normalizedY = flip.flipY
    ? 1 - (posY / 100)
    : posY / 100;

  // Calculate text center position within the print area

  const textCenterY = pixelTop + normalizedY * pixelHeight;

  // Scale font size relative to canvas/print area
  // Base font size is relative to the print area height
  const scaledFontSize = (text.fontSize / 100) * pixelHeight * 0.8;

  // Build font string
  const fontWeight = text.fontWeight === 'bold' ? 'bold' : 'normal';
  const fontStyle = text.fontStyle === 'italic' ? 'italic' : 'normal';
  const fontString = `${fontStyle} ${fontWeight} ${scaledFontSize}px ${text.fontFamily}`;

  // Save context and create clipping region to constrain text within print area
  ctx.save();
  ctx.font = fontString;
  const lines = text.content.split('\n');
  const textWidth = surfaceAspect(modelKey) === 1 ? 0 :
    lines.reduce((width, line) => Math.max(width, ctx.measureText(line).width), 0);
  const bounds = horizontalPrintBounds(modelKey, pixelLeft, pixelWidth, normalizedX, textWidth);
  ctx.beginPath();
  ctx.rect(bounds.left, pixelTop, bounds.width, pixelHeight);
  ctx.clip();

  ctx.translate(bounds.center, textCenterY);
  const scaleX = flip.flipX ? -1 : 1;
  const scaleY = flip.flipY ? -1 : 1;
  ctx.scale(scaleX, scaleY);
  const extraRotation = MODEL_UV_EXTRA_ROTATION[modelKey]?.[text.area] ?? 0;
  if (extraRotation) ctx.rotate(extraRotation);

  ctx.fillStyle = text.color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Draw the text - handle multi-line text
  const lineHeight = scaledFontSize * 1.2; // 1.2x font size for line spacing
  const totalHeight = (lines.length - 1) * lineHeight;
  const startY = -totalHeight / 2;
  
  lines.forEach((line, index) => {
    ctx.fillText(line, 0, startY + index * lineHeight);
  });
  ctx.restore();
}

function ModelWithDecal({
  scene,
  modelPath,
  onDecalImageError,
  color = '#d1d1cf',
  autoRotate = true,
  rotationSpeed = 0.01,
  dragRotate = false,
  rotationRef,
  targetRotation,
  initialRotation,
  decals,
  texts,
  onSceneReady,
  onBoundsReady,
  texturePreviewSize = EDITOR_TEXTURE_PREVIEW_SIZE,
  isDragging = false,
}: ModelWithDecalProps) {
  const groupRef = useRef<THREE.Group>(null);
  const snapTargetRef = useRef(targetRotation);
  const lastSnapTargetKeyRef = useRef('');
  const snapActiveRef = useRef(false);

  if (targetRotation) {
    const snapKey = `${targetRotation.x}:${targetRotation.y}:${targetRotation.key ?? ''}`;
    if (snapKey !== lastSnapTargetKeyRef.current) {
      lastSnapTargetKeyRef.current = snapKey;
      snapActiveRef.current = true;
    }
    snapTargetRef.current = targetRotation;
  }

  useEffect(() => {
    if (isDragging) {
      snapActiveRef.current = false;
    }
  }, [isDragging]);

  const bakedTexture = useDecalTexture(
    decals,
    texts,
    color,
    modelPath,
    texturePreviewSize,
    onDecalImageError
  );
  const previewColor = useMemo(() => toPreviewGarmentColor(color), [color]);

  const clonedScene = useMemo(() => {
    const clone = scene.clone(true);
    clone.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.material = new THREE.MeshStandardMaterial({
          color: bakedTexture ? '#ffffff' : new THREE.Color(previewColor),
          map: bakedTexture || null,
          roughness: 0.5,
          metalness: 0.1,
        });
      }
    });
    const box = new THREE.Box3().setFromObject(clone);
    const center = box.getCenter(new THREE.Vector3());
    clone.position.sub(center);
    return clone;
  }, [scene, previewColor, bakedTexture]);

  useEffect(() => {
    const sphere = new THREE.Sphere();
    new THREE.Box3().setFromObject(clonedScene).getBoundingSphere(sphere);
    onBoundsReady?.(sphere.radius);
    return () => {
      clonedScene.traverse(child => {
        if (child instanceof THREE.Mesh && child.material instanceof THREE.Material) child.material.dispose();
      });
    };
  }, [clonedScene, onBoundsReady]);

  useEffect(() => {
    if (onSceneReady && clonedScene) {
      onSceneReady(clonedScene);
    }
  }, [onSceneReady, clonedScene]);

  useFrame((_, delta) => {
    if (groupRef.current) {
      if (dragRotate && rotationRef) {
        const target = snapTargetRef.current;
        if (snapActiveRef.current && target && !isDragging) {
          const distX = angleDistance(rotationRef.current.x, target.x);
          const distY = angleDistance(rotationRef.current.y, target.y);
          if (distX > 0.01 || distY > 0.01) {
            const t = 1 - Math.exp(-14 * delta);
            rotationRef.current.x = lerpAngle(rotationRef.current.x, target.x, t);
            rotationRef.current.y = lerpAngle(rotationRef.current.y, target.y, t);
          } else {
            rotationRef.current.x = target.x;
            rotationRef.current.y = target.y;
            snapActiveRef.current = false;
          }
        }
        groupRef.current.rotation.y = rotationRef.current.y;
        groupRef.current.rotation.x = rotationRef.current.x;
      } else if (autoRotate) {
        groupRef.current.rotation.y += rotationSpeed;
      } else if (initialRotation) {
        groupRef.current.rotation.x = initialRotation.x;
        groupRef.current.rotation.y = initialRotation.y;
      }
    }
  });

  return (
    <group ref={groupRef}>
      <primitive object={clonedScene} />
    </group>
  );
}

/** Inside Canvas only — uses drei Html + useProgress. */
function CanvasLoadingSpinner() {
  const { progress } = useProgress();
  return (
    <Html center>
      <div className="flex flex-col items-center gap-3">
        <Loader2 className="w-8 h-8 text-primary-500 animate-spin" />
        <span className="text-sm text-gray-500">Učitavanje... {progress.toFixed(0)}%</span>
      </div>
    </Html>
  );
}

/** Outside Canvas — plain DOM, no R3F hooks. */
function EditorModelLoadingOverlay({ hint }: { hint?: string }) {
  return (
    <div className="flex flex-col items-center gap-3">
      <Loader2 className="h-8 w-8 animate-spin text-purple-400" aria-hidden />
      <span className="text-sm text-gray-400">Učitavanje modela…</span>
      {hint ? <p className="max-w-xs text-center text-xs text-gray-500">{hint}</p> : null}
    </div>
  );
}

function CameraController({ radius, padding = 0.55, fov = 50 }: { radius: number; padding?: number; fov?: number }) {
  const { camera } = useThree();
  const targetZ = useRef(5);

  useEffect(() => {
    if (radius > 0) {
      const fovRad = (fov * Math.PI) / 180;
      targetZ.current = (radius / Math.sin(fovRad / 2)) * (1 + padding);
    }
  }, [radius, padding, fov]);

  useFrame(() => {
    camera.position.z += (targetZ.current - camera.position.z) * 0.12;
    camera.position.x = 0;
    camera.position.y = 0;
    camera.lookAt(0, 0, 0);
  });

  return null;
}

interface EditorModelViewerProps {
  /** Catalog or bucket URL — viewer builds local → remote load chain. */
  modelPath: string;
  /** @deprecated Chain is built from modelPath; ignored if set. */
  fallbackModelPath?: string | null;
  color?: string;
  autoRotate?: boolean;
  rotationSpeed?: number;
  className?: string;
  showShadow?: boolean;
  interactive?: boolean;
  enableZoom?: boolean;
  dragToRotate?: boolean;
  backgroundColor?: string;
  decals?: DecalConfig[];
  texts?: TextConfig[];
  targetRotation?: { x: number; y: number; key?: string };
  initialRotation?: { x: number; y: number };
  texturePreviewSize?: number;
}

const EditorModelViewer = forwardRef<EditorModelViewerHandle, EditorModelViewerProps>(({
  modelPath,
  fallbackModelPath = null,
  color = '#d1d1cf',
  autoRotate = true,
  rotationSpeed = 0.01,
  className = '',
  showShadow = false,
  interactive = true,
  enableZoom = true,
  dragToRotate = false,
  backgroundColor = 'transparent',
  decals,
  texts,
  targetRotation,
  initialRotation,
  texturePreviewSize = EDITOR_TEXTURE_PREVIEW_SIZE,
}, ref) => {
  const [loadGeneration, setLoadGeneration] = useState(0);
  const loadChain = useMemo(() => buildModelLoadChain(modelPath), [modelPath]);
  const modelLoad = useGltfSceneChain(loadChain, loadGeneration);
  const activeModelPath = modelLoad.activeUrl ?? loadChain[0] ?? modelPath;
  const loadedScene = modelLoad.scene;
  const [decalWarning, setDecalWarning] = useState<string | null>(null);
  const [webglLost, setWebglLost] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [lastMouse, setLastMouse] = useState({ x: 0, y: 0 });
  const [isMobile, setIsMobile] = useState(false);
  const rotationRef = useRef({ x: 0, y: 0 });
  const sceneRef = useRef<THREE.Object3D | null>(null);
  const [boundingRadius, setBoundingRadius] = useState(0);
  const webglCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const threeStateRef = useRef<{ gl: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.Camera } | null>(null);

  const handleRetryLoad = useCallback(() => {
    setWebglLost(false);
    setDecalWarning(null);
    setLoadGeneration(g => g + 1);
  }, []);

  const handleDecalImageError = useCallback((err: ClassifiedEditorError) => {
    setDecalWarning(userMessageForDecalWarning(err));
  }, []);

  useEffect(() => {
    setDecalWarning(null);
  }, [modelPath, loadGeneration]);

  useEffect(() => {
    if (!dragToRotate || !initialRotation) return;
    rotationRef.current.x = initialRotation.x;
    rotationRef.current.y = initialRotation.y;
  }, [dragToRotate, modelPath, initialRotation?.x, initialRotation?.y]);

  // Detect mobile for position adjustment
  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 768);
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // Export function

  const waitForRender = useCallback(async () => {
    return new Promise<void>((resolve) => {
      const state = threeStateRef.current;
      if (!state) { setTimeout(resolve, 80); return; }
      (state.gl as THREE.WebGLRenderer).setAnimationLoop(() => {
        (state.gl as THREE.WebGLRenderer).setAnimationLoop(null);
        resolve();
      });
    });
  }, []);

  // Export preview images — rotate model to each used area and capture WebGL screenshot
  const exportPreviewImages = useCallback(async () => {
    const canvas = webglCanvasRef.current;
    if (!canvas || !dragToRotate) return [];

    const modelKey = resolveModelKey(activeModelPath);
    const modelAreaKeys = Object.keys(MODEL_UV_PRINT_AREAS[modelKey] || { front: DEFAULT_UV_PRINT_AREA });
    const used = new Set<string>();
    (decals || []).forEach(d => { if (d.texture && d.area) used.add(d.area); });
    (texts || []).forEach(t => { if (t.content?.trim() && t.area) used.add(t.area); });

    const priorityOrder = ['front', 'brim', 'back', 'leftSleeve', 'rightSleeve'];
    const areasToCapture = priorityOrder.filter(a => used.has(a) && modelAreaKeys.includes(a));
    if (areasToCapture.length === 0) return [];

    const originalRotation = { ...rotationRef.current };
    const captures: Array<{ name: string; dataUrl: string }> = [];

    const captureHighResPng = (): string => {
      const state = threeStateRef.current;
      if (!state) return '';
      const gl = state.gl as THREE.WebGLRenderer;
      const dom = gl.domElement;
      const prevW = dom.width, prevH = dom.height;
      const prevPR = gl.getPixelRatio();
      const nw = Math.round(prevW * PREVIEW_EXPORT_PIXEL_SCALE);
      const nh = Math.round(prevH * PREVIEW_EXPORT_PIXEL_SCALE);
      const cam = state.camera as THREE.PerspectiveCamera;
      gl.setPixelRatio(1);
      gl.setSize(nw, nh, false);
      cam.aspect = nw / nh;
      cam.updateProjectionMatrix();
      gl.render(state.scene, cam);
      const dataUrl = dom.toDataURL('image/png');
      gl.setPixelRatio(prevPR);
      gl.setSize(prevW, prevH, false);
      cam.aspect = prevW / prevH;
      cam.updateProjectionMatrix();
      gl.render(state.scene, cam);
      return dataUrl;
    };

    for (const area of areasToCapture) {
      const target = PREVIEW_CAPTURE_ROTATIONS[area] || PREVIEW_CAPTURE_ROTATIONS.front;
      rotationRef.current = { ...target };
      await waitForRender();
      captures.push({ name: area, dataUrl: captureHighResPng() });
    }

    rotationRef.current = originalRotation;
    await waitForRender();
    return captures;
  }, [dragToRotate, activeModelPath, waitForRender, decals, texts]);

  const exportPrintZones = useCallback(async (): Promise<Array<{ name: string; dataUrl: string; widthCm: number; heightCm: number }>> => {
    const modelKey = resolveModelKey(activeModelPath);
    const modelAreas = MODEL_UV_PRINT_AREAS[modelKey] || { front: DEFAULT_UV_PRINT_AREA };
    const usedAreas = new Set<string>();
    (decals || []).forEach(d => { if (d.texture && d.area) usedAreas.add(d.area); });
    (texts || []).forEach(t => { if (t.content?.trim() && t.area) usedAreas.add(t.area); });

    const areasToExport = Array.from(usedAreas).filter(a => Boolean(modelAreas[a]));
    if (areasToExport.length === 0) return [];

    // Re-bake texture at high resolution for print
    const sourceCanvas = document.createElement('canvas');
    sourceCanvas.width = PRINT_ATLAS_SOURCE_SIZE;
    sourceCanvas.height = PRINT_ATLAS_SOURCE_SIZE;
    const sourceCtx = sourceCanvas.getContext('2d');
    if (!sourceCtx) return [];

    sourceCtx.clearRect(0, 0, sourceCanvas.width, sourceCanvas.height);

    const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Failed: ${src}`));
      img.src = src;
    });

    for (const decal of (decals || [])) {
      if (!decal.texture || !decal.area || !usedAreas.has(decal.area)) continue;
      try {
        const img = await loadImage(decal.texture);
        drawDecalToCanvas(sourceCtx, img, decal, activeModelPath);
      } catch { /* skip */ }
    }
    (texts || []).forEach(text => {
      if (!text.content?.trim() || !usedAreas.has(text.area)) return;
      drawTextToCanvas(sourceCtx, text, activeModelPath);
    });

    const zones: Array<{ name: string; dataUrl: string; widthCm: number; heightCm: number }> = [];

    for (const areaName of areasToExport) {
      const area = modelAreas[areaName] || DEFAULT_UV_PRINT_AREA;
      const dims = modelKey.includes('/badge') ? { widthCm: 5.8, heightCm: 5.8 } : PRINT_ZONE_DIMENSIONS_CM[areaName] || PRINT_ZONE_DIMENSIONS_CM.front;
      const exportCanvas = document.createElement('canvas');
      exportCanvas.width = Math.round((dims.widthCm / 2.54) * PRINT_EXPORT_DPI);
      exportCanvas.height = Math.round((dims.heightCm / 2.54) * PRINT_EXPORT_DPI);
      const ctx = exportCanvas.getContext('2d');
      if (!ctx) continue;

      const srcX = area.uMin * sourceCanvas.width;
      const srcY = (1 - area.vMax) * sourceCanvas.height;
      const srcW = (area.uMax - area.uMin) * sourceCanvas.width;
      const srcH = (area.vMax - area.vMin) * sourceCanvas.height;
      drawPrintZone(ctx, sourceCanvas, srcX, srcY, srcW, srcH, modelKey);

      // Correct UV flips for print output
      const flip = MODEL_UV_FLIP[modelKey]?.[areaName] ?? DEFAULT_FLIP;
      if (flip.flipX || flip.flipY) {
        const corrected = document.createElement('canvas');
        corrected.width = exportCanvas.width;
        corrected.height = exportCanvas.height;
        const cc = corrected.getContext('2d')!;
        cc.save();
        cc.translate(flip.flipX ? corrected.width : 0, flip.flipY ? corrected.height : 0);
        cc.scale(flip.flipX ? -1 : 1, flip.flipY ? -1 : 1);
        cc.drawImage(exportCanvas, 0, 0);
        cc.restore();
        ctx.clearRect(0, 0, exportCanvas.width, exportCanvas.height);
        ctx.drawImage(corrected, 0, 0);
      }

      zones.push({ name: areaName, dataUrl: exportCanvas.toDataURL('image/png'), widthCm: dims.widthCm, heightCm: dims.heightCm });
    }

    return zones;
  }, [activeModelPath, decals, texts]);

  useImperativeHandle(ref, () => ({
    exportPreviewImages,
    exportPrintZones,
  }), [exportPreviewImages, exportPrintZones]);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (dragToRotate) {
      setIsDragging(true);
      setLastMouse({ x: e.clientX, y: e.clientY });
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isDragging && dragToRotate) {
      const deltaX = e.clientX - lastMouse.x;
      const deltaY = e.clientY - lastMouse.y;
      
      rotationRef.current = {
        x: rotationRef.current.x + deltaY * 0.005,
        y: rotationRef.current.y + deltaX * 0.005,
      };
      
      setLastMouse({ x: e.clientX, y: e.clientY });
    }
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  const handleMouseLeave = () => {
    setIsDragging(false);
  };

  // Touch handlers for mobile
  const handleTouchStart = (e: React.TouchEvent) => {
    if (dragToRotate && e.touches.length === 1) {
      setIsDragging(true);
      setLastMouse({ x: e.touches[0].clientX, y: e.touches[0].clientY });
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (isDragging && dragToRotate && e.touches.length === 1) {
      const deltaX = e.touches[0].clientX - lastMouse.x;
      const deltaY = e.touches[0].clientY - lastMouse.y;
      
      rotationRef.current = {
        x: rotationRef.current.x + deltaY * 0.005,
        y: rotationRef.current.y + deltaX * 0.005,
      };
      
      setLastMouse({ x: e.touches[0].clientX, y: e.touches[0].clientY });
    }
  };

  const handleTouchEnd = () => {
    setIsDragging(false);
  };

  if (webglLost || modelLoad.status === 'exhausted') {
    return (
      <EditorModelFatalFallback
        error={webglLost
          ? { code: 'WEBGL_CONTEXT_LOST', source: 'local_gltf', message: 'WebGL context lost', recoverable: true, recovery: 'retry' }
          : modelLoad.lastError}
        className={className}
        onRetry={handleRetryLoad}
      />
    );
  }

  if (modelLoad.status === 'loading' || !loadedScene) {
    return (
      <div className={`relative flex min-h-[280px] items-center justify-center ${className}`}>
        <EditorModelLoadingOverlay
          hint={modelLoad.errors.length > 0 ? 'Učitavam rezervni model…' : undefined}
        />
      </div>
    );
  }

  const runtimeErrorFallback = (
    <EditorModelFatalFallback
      error={modelLoad.lastError}
      className="min-h-[200px]"
      onRetry={handleRetryLoad}
    />
  );

  return (
    <ModelErrorBoundary
      key={`${activeModelPath}-${loadGeneration}`}
      fallback={runtimeErrorFallback}
      onError={() => setWebglLost(true)}
    >
      <div 
        className={`relative ${className}`}
        style={{ 
          backgroundColor, 
          cursor: dragToRotate ? (isDragging ? 'grabbing' : 'grab') : 'default',
          touchAction: dragToRotate ? 'none' : 'auto'
        }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseLeave}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
      {decalWarning ? (
        <div
          className="absolute left-2 right-2 top-2 z-20 flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-950/90 px-3 py-2 text-xs text-amber-100"
          role="status"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden />
          <span>{decalWarning}</span>
          <button
            type="button"
            className="ml-auto shrink-0 text-amber-300/80 hover:text-white"
            onClick={() => setDecalWarning(null)}
            aria-label="Zatvori"
          >
            ×
          </button>
        </div>
      ) : null}
      <Canvas
        key={`${activeModelPath}-${texturePreviewSize}-${loadGeneration}`}
        camera={{ position: [0, 0, 5], fov: 50 }}
        dpr={surfaceAspect(resolveModelKey(activeModelPath)) !== 1 ? 2 : isSafari() ? 1 : [1, 2]}
        gl={{
          antialias: true,
          alpha: true,
          preserveDrawingBuffer: true,
          powerPreference: isSafari() ? 'default' : 'high-performance',
        }}
        onCreated={({ gl, scene, camera }) => {
          webglCanvasRef.current = gl.domElement;
          threeStateRef.current = { gl, scene, camera };
          const canvas = gl.domElement;
          const onContextLost = (e: Event) => {
            e.preventDefault();
            logEditorModelError(
              {
                code: 'WEBGL_CONTEXT_LOST',
                source: 'local_gltf',
                message: 'WebGL context lost',
                recoverable: true,
                recovery: 'retry',
              },
              'webgl'
            );
            setWebglLost(true);
          };
          canvas.addEventListener('webglcontextlost', onContextLost);
        }}
      >
        <Suspense fallback={<CanvasLoadingSpinner />}>
          <CameraController radius={boundingRadius} padding={0.55} />
          
          {/* Lighting — far behind and above the model for subtle backlit look */}
          <ambientLight intensity={0.3} />
          <directionalLight position={[5, 6, -12]} intensity={0.8} />
          <directionalLight position={[-5, 6, -10]} intensity={0.4} />
          
          {/* Purple rim light for brand effect — far behind the model */}
          <pointLight position={[-4, 2, -10]} intensity={2} color="#7c3aed" distance={15} />
          <pointLight position={[4, 2, -10]} intensity={1.2} color="#7c3aed" distance={15} />
          
          <group position={[0, isMobile ? -0.02 : 0, 0]}>
            <Center>
              <ModelWithDecal
                scene={loadedScene}
                modelPath={activeModelPath}
                onDecalImageError={handleDecalImageError}
                color={color}
                autoRotate={dragToRotate ? false : autoRotate}
                rotationSpeed={rotationSpeed}
                dragRotate={dragToRotate}
                rotationRef={rotationRef}
                targetRotation={targetRotation}
                initialRotation={initialRotation}
                decals={decals}
                texts={texts}
                texturePreviewSize={texturePreviewSize}
                isDragging={isDragging}
                onBoundsReady={setBoundingRadius}
                onSceneReady={(scene) => { sceneRef.current = scene; }}
              />
            </Center>
          </group>
          
          {interactive && !dragToRotate && (
            <OrbitControls
              enablePan={false}
              enableZoom={enableZoom}
              minDistance={0.5}
              maxDistance={10}
              autoRotate={false}
              target={[0, 0, 0]}
            />
          )}
          
          <hemisphereLight args={["#fffaf3", "#756292", 1.5]} />
          <directionalLight position={[3, 5, 5]} intensity={2} />
        </Suspense>
      </Canvas>
      </div>
    </ModelErrorBoundary>
  );
});

EditorModelViewer.displayName = 'EditorModelViewer';

export default EditorModelViewer;