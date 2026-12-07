'use client';

import { drawLighterWrap } from '@/lib/lighter-wrap';
import { surfaceAspect, drawPrintZone, previewWindow, horizontalPrintBounds, mugFrontViewScale } from '@/lib/mug-print';
import React, { Suspense, useRef, useState, useEffect, useMemo, useCallback, forwardRef, useImperativeHandle, useReducer, Component, ErrorInfo, ReactNode } from 'react';
import { Canvas, useFrame, useThree, useLoader } from '@react-three/fiber';
import { OrbitControls, Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { Loader2 } from 'lucide-react';
import { EDITOR_TEXTURE_PREVIEW_SIZE, EMBED_TEXTURE_PREVIEW_SIZE } from '@/editors/bsc/components/3d/editor-model-constants';
import { isSafari } from '@/editors/bsc/lib/browser';
import { dracoLoader } from '@/editors/bsc/lib/gltf-prefetch';
import { resolveFallbackModelPath, resolveModelKey, resolveRenderableModelPath } from '@/editors/bsc/lib/renderable-model-path';

export { EDITOR_TEXTURE_PREVIEW_SIZE, EMBED_TEXTURE_PREVIEW_SIZE };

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
  modelPath: string;
  uvModelPath?: string;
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
  onTextureCanvasReady?: (canvas: HTMLCanvasElement | null) => void;
  texturePreviewSize?: number;
  onBoundsReady?: (radius: number) => void;
}

// Export handle type for external use
export interface EditorModelViewerExportApi {
  exportGLTF: () => void;
  exportPreviewImages: () => Promise<Array<{ name: string; dataUrl: string }>>;
  exportPrintZones: () => Promise<Array<{ name: string; dataUrl: string; widthCm: number; heightCm: number }>>;
}

export interface EditorModelViewerHandle extends EditorModelViewerExportApi {}

// UV bounding boxes for print areas (uMin, vMin, uMax, vMax) in 0-1 UV space
// Different models have different UV layouts
const MODEL_UV_PRINT_AREAS: Record<string, Record<string, { uMin: number; vMin: number; uMax: number; vMax: number }>> = {
  '/bsc/shirt/scene.gltf': {
    'front':       { uMin: 0.1804, vMin: 0.5036, uMax: 0.4663, vMax: 0.8460 },
    'back':        { uMin: 0.6499, vMin: 0.4786, uMax: 0.9318, vMax: 0.8380 },
    'rightSleeve': { uMin: 0.7334, vMin: 0.2417, uMax: 0.8820, vMax: 0.3640 },
    'leftSleeve':  { uMin: 0.1466, vMin: 0.2134, uMax: 0.2915, vMax: 0.3403 },
  },
  '/bsc/badge/scene.gltf': {
    'front':       { uMin: 0.03, vMin: 0.03, uMax: 0.97, vMax: 0.97 },
  },
  '/bsc/cup/scene.gltf': {
    'front':       { uMin: 0.375, vMin: 0.32103097438812256, uMax: 0.625, vMax: 0.6652200222015381 },
  },
  '/bsc/lighter/scene.gltf': {
    'front':       { uMin: 0.0036730000283569098, vMin: 0.25281697511672974, uMax: 0.9981309771537781, vMax: 0.9391890168190002 },
  },
  '/bsc/cap/scene.gltf': {
    'front':       { uMin: 0.10, vMin: 0.68, uMax: 0.40, vMax: 0.82 },
    brim: { uMin: 0.5645, vMin: 0.145, uMax: 0.9355, vMax: 0.355 },
  },
  '/bsc/pen/scene.gltf': {
    'front':       { uMin: 0.10543300211429596, vMin: 0.05636197328567505, uMax: 0.3930619955062866, vMax: 0.8954920172691345 },
  },
  '/bsc/bag/scene.gltf': {
    'front':       { uMin: 0.3649, vMin: 0.6563, uMax: 0.6323, vMax: 0.9684 },
    'back':        { uMin: 0.0381, vMin: 0.6552, uMax: 0.3055, vMax: 0.9673 },
  },
  '/bsc/hoodie/scene.gltf': {
    'front':       { uMin: 0.1951, vMin: 0.6065, uMax: 0.3583, vMax: 0.7717 },
    'back':        { uMin: 0.5662, vMin: 0.5974, uMax: 0.7790, vMax: 0.8134 },
    'leftSleeve':  { uMin: 0.3875, vMin: 0.1365, uMax: 0.4695, vMax: 0.1904 },
    'rightSleeve': { uMin: 0.5134, vMin: 0.1265, uMax: 0.5902, vMax: 0.1809 },
  },
};

// Default fallback for models without specific UV mapping
const DEFAULT_UV_PRINT_AREA = { uMin: 0.1, vMin: 0.1, uMax: 0.9, vMax: 0.9 };

// Per-model per-area flip overrides for UV orientation.
// Default behaviour (when not listed here) is { flipX: false, flipY: true } — vertical flip only.
// Set flipX / flipY to control how the decal/text is drawn in each print area.
const MODEL_UV_FLIP: Record<string, Record<string, { flipX: boolean; flipY: boolean }>> = {
  '/bsc/badge/scene.gltf': { front: { flipX: false, flipY: false } },
  '/bsc/cap/scene.gltf': { front: { flipX: false, flipY: false }, brim: { flipX: false, flipY: false } },
  // On the front of the pen, increasing U moves left and increasing atlas Y moves down.
  '/bsc/pen/scene.gltf': { front: { flipX: true, flipY: false } },
  '/bsc/bag/scene.gltf': {
    'front': { flipX: true, flipY: false }, // Bag front UV is horizontally mirrored
  },
};

const DEFAULT_FLIP = { flipX: false, flipY: true };

// Per-model per-area extra rotation (in radians) applied when drawing decals/text.
// Use this when a UV island is oriented differently from the model surface (e.g. sleeves).
const MODEL_UV_EXTRA_ROTATION: Record<string, Record<string, number>> = {
  '/bsc/hoodie/scene.gltf': {
    'leftSleeve':  Math.PI / 2,  // 90° to align with sleeve direction
    'rightSleeve': -Math.PI / 2,
  },
};

// Per-model per-area position remapping to correct drag direction when UV is rotated.
// swapXY: swap x/y axes, invertX/invertY: invert after swap.
interface PositionRemap { swapXY: boolean; invertX: boolean; invertY: boolean }
const MODEL_UV_POSITION_REMAP: Record<string, Record<string, PositionRemap>> = {
  '/bsc/hoodie/scene.gltf': {
    'leftSleeve':  { swapXY: true, invertX: true, invertY: false },
    'rightSleeve': { swapXY: true, invertX: false, invertY: true },
  },
};

// Models where the non-print area should have a different color than the base color
// backgroundColor is the color for the rest of the model, baseColor goes to print area
const MODEL_BACKGROUND_COLORS: Record<string, string> = {
  '/bsc/lighter/scene.gltf': '#808080', // Gray for the body, black for the print area
};

const PRINT_ZONE_DIMENSIONS_CM: Record<string, { widthCm: number; heightCm: number }> = {
  brim: { widthCm: 10.6, heightCm: 6 },
  front: { widthCm: 38, heightCm: 60 },
  back: { widthCm: 38, heightCm: 60 },
  leftSleeve: { widthCm: 5, heightCm: 10 },
  rightSleeve: { widthCm: 5, heightCm: 10 },
};

const PREVIEW_CAPTURE_ROTATIONS: Record<string, { x: number; y: number }> = {
  brim: { x: 1, y: 0 },
  front: { x: 0.08, y: -0.35 },
  back: { x: 0.08, y: Math.PI + 0.35 },
  leftSleeve: { x: 0.12, y: Math.PI / 2 - 0.28 },
  rightSleeve: { x: 0.12, y: -Math.PI / 2 + 0.28 },
};

/** Multiplier for WebGL buffer size when exporting preview PNGs (A4 sheet / storage). */
const PREVIEW_EXPORT_PIXEL_SCALE = 2.5

const PRINT_EXPORT_DPI = 300;

/** Offscreen atlas for print-zone export — keep higher so crop → 300 DPI stays sharp. */
const PRINT_ATLAS_SOURCE_SIZE = 2048;

// Creates a canvas texture with multiple decals and texts baked at correct UV positions
function useDecalTexture(
  decals: DecalConfig[] | undefined,
  texts: TextConfig[] | undefined,
  baseColor: string,
  modelPath: string,
  onCanvasReady?: (canvas: HTMLCanvasElement | null) => void,
  texturePreviewSize: number = EDITOR_TEXTURE_PREVIEW_SIZE,
): THREE.CanvasTexture | null {
  const modelKey = resolveModelKey(modelPath);
  const mugArea = surfaceAspect(modelKey) !== 1 ? MODEL_UV_PRINT_AREAS[modelKey]?.front : undefined;
  const { x, y, offsetX, offsetY } = previewWindow(mugArea);
  const previewSize = mugArea ? texturePreviewSize * 2 : texturePreviewSize;
  const textureRef = useRef<THREE.CanvasTexture | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imagesRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const [imagesLoaded, setImagesLoaded] = useState(0);
  /** Refs set in an effect do not re-render; bump so we return the CanvasTexture from the hook on the next render (otherwise map stays null until e.g. orbit drag). */
  const [, commitTextureToReact] = useReducer((n: number) => n + 1, 0);
  const invalidate = useThree((s) => s.invalidate);
  // Parent often passes an inline callback; must not be an effect dep — it would re-run every
  // render, reset canvas dimensions (clearing pixels) without re-triggering the draw effect → black model.
  const onCanvasReadyRef = useRef(onCanvasReady);
  onCanvasReadyRef.current = onCanvasReady;

  // Create / resize canvas and texture (only when preview size changes)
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
      onCanvasReadyRef.current?.(canvasRef.current);
      commitTextureToReact();
    } else {
      textureRef.current.needsUpdate = true;
    }
    textureRef.current.repeat.set(x, y);
    textureRef.current.offset.set(offsetX, offsetY);
  }, [previewSize, x, y, offsetX, offsetY]);

  // Load images for all decals
  useEffect(() => {
    // If no decals, just clear and return
    if (!decals || decals.length === 0) {
      imagesRef.current.clear();
      // Trigger a re-render + draw pass when only text (or no images) — prev===0 noop was a bug
      setImagesLoaded(Date.now());
      return;
    }

    // Load each unique texture
    const texturesToLoad = decals
      .filter(d => d.texture)
      .map(d => ({ area: d.area || 'front', texture: d.texture! }));

    let loadedCount = 0;
    
    texturesToLoad.forEach(({ area, texture }) => {
      // Skip if already loaded with same URL
      const existingImg = imagesRef.current.get(area);
      if (existingImg && existingImg.src === texture) {
        loadedCount++;
        return;
      }

      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        imagesRef.current.set(area, img);
        // Use a unique timestamp to force re-render
        setImagesLoaded(Date.now());
      };
      img.src = texture;
    });

    // Remove images for areas that no longer have decals
    const activeAreas = new Set(texturesToLoad.map(t => t.area));
    imagesRef.current.forEach((_, area) => {
      if (!activeAreas.has(area as any)) {
        imagesRef.current.delete(area);
      }
    });
  }, [decals]);

  // Create stable dependency string for decal positions/properties
  const decalsDeps = useMemo(() => {
    if (!decals) return '';
    return decals.map(d => 
      `${d.area}:${d.texture}:${d.position.x}:${d.position.y}:${d.scale}:${d.rotation}`
    ).join('|');
  }, [decals]);

  // Create stable dependency string for text properties
  const textsDeps = useMemo(() => {
    if (!texts) return '';
    return texts.map(t => 
      `${t.area}:${t.content}:${t.position.x}:${t.position.y}:${t.fontSize}:${t.fontFamily}:${t.fontWeight}:${t.fontStyle}:${t.color}`
    ).join('|');
  }, [texts]);

  // Draw to canvas whenever anything changes
  useEffect(() => {
    if (!canvasRef.current || !textureRef.current) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(x, 0, 0, y, offsetX * previewSize, offsetY * previewSize);
    ctx.imageSmoothingQuality = "high";

    // Check if this model has a different background color
    const backgroundOverride = MODEL_BACKGROUND_COLORS[modelKey];
    
    // Clear and fill with background color (or base color if no override)
    ctx.fillStyle = backgroundOverride || baseColor;
    ctx.fillRect(0, 0, previewSize, previewSize);
    
    // If model has background override, fill the print area with base color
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
  const modelKey = resolveModelKey(modelPath);

  // Get the UV bounds for the selected area based on model
  const modelAreas = MODEL_UV_PRINT_AREAS[modelKey] || MODEL_UV_PRINT_AREAS['/bsc/shirt/scene.gltf'];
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
  const modelKey = resolveModelKey(modelPath);

  // Get the UV bounds for the selected area based on model
  const modelAreas = MODEL_UV_PRINT_AREAS[modelKey] || MODEL_UV_PRINT_AREAS['/bsc/shirt/scene.gltf'];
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

  // Remap position for rotated UV areas (e.g. sleeves)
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

function useModelScene(modelPath: string) {
  const gltf = useLoader(GLTFLoader, modelPath, (loader) => {
    loader.setDRACOLoader(dracoLoader);
  });
  return gltf.scene;
}

function ModelWithDecal({ 
  modelPath,
  uvModelPath,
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
  onTextureCanvasReady,
  texturePreviewSize = EDITOR_TEXTURE_PREVIEW_SIZE,
  onBoundsReady,
}: ModelWithDecalProps) {
  const groupRef = useRef<THREE.Group>(null);
  const scene = useModelScene(modelPath);
  const [isSnapping, setIsSnapping] = useState(false);
  const lastTargetRef = useRef<typeof targetRotation>(undefined);
  
  // Detect when target rotation changes and start snapping
  useEffect(() => {
    if (targetRotation && 
        (lastTargetRef.current?.x !== targetRotation.x || 
         lastTargetRef.current?.y !== targetRotation.y ||
         lastTargetRef.current?.key !== targetRotation.key)) {
      setIsSnapping(true);
      lastTargetRef.current = { ...targetRotation };
    }
  }, [targetRotation]);
  
  // Create the baked texture with all decals and texts
  const bakedTexture = useDecalTexture(decals, texts, color, uvModelPath ?? resolveModelKey(modelPath), onTextureCanvasReady, texturePreviewSize);

  // Clone and configure the scene with the baked texture
  const { clonedScene, radius } = useMemo(() => {
    const clone = scene.clone(true);
    
    // Apply material with baked texture to all meshes
    clone.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        const material = new THREE.MeshStandardMaterial({
          color: bakedTexture ? '#ffffff' : new THREE.Color(color),
          map: bakedTexture || null,
          roughness: 0.5,
          metalness: 0.1,
        });
        mesh.material = material;
      }
    });
    
    // Calculate bounding box, center the model, emit bounding sphere radius
    const box = new THREE.Box3().setFromObject(clone);
    const center = box.getCenter(new THREE.Vector3());
    clone.position.sub(center);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    return { clonedScene: clone, radius: sphere.radius };
  }, [scene, color, bakedTexture]);

  useEffect(() => { onBoundsReady?.(radius); }, [onBoundsReady, radius]);

  // Notify parent when scene is ready for export
  useEffect(() => {
    if (onSceneReady && clonedScene) {
      onSceneReady(clonedScene);
    }
  }, [onSceneReady, clonedScene]);

  useFrame((_, delta) => {
    if (groupRef.current) {
      if (dragRotate && rotationRef) {
        // Smoothly interpolate to target rotation when snapping
        if (isSnapping && targetRotation) {
          const lerpFactor = 1 - Math.exp(-12 * delta);
          const yawError = targetRotation.y - rotationRef.current.y;
          rotationRef.current.x += (targetRotation.x - rotationRef.current.x) * lerpFactor;
          rotationRef.current.y += Math.atan2(Math.sin(yawError), Math.cos(yawError)) * lerpFactor;
          
          // Stop snapping once we're close enough to target
          const distX = Math.abs(targetRotation.x - rotationRef.current.x);
          const distY = Math.abs(Math.atan2(Math.sin(yawError), Math.cos(yawError)));
          if (distX < 0.01 && distY < 0.01) {
            setIsSnapping(false);
          }
        }
        groupRef.current.rotation.y = rotationRef.current.y;
        groupRef.current.rotation.x = rotationRef.current.x;
      } else if (autoRotate) {
        groupRef.current.rotation.y += rotationSpeed;
      } else if (initialRotation) {
        // Apply static initial rotation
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

// Auto-fits model. Snaps immediately on first radius, lerps on subsequent changes.
function CameraController({ radius, padding = 0.55, fov = 50 }: { radius: number; padding?: number; fov?: number }) {
  const { camera, size } = useThree();
  const targetRef = useRef(0);
  const snappedRef = useRef(false);

  useEffect(() => {
    if (radius <= 0) return;
    const cam = camera as THREE.PerspectiveCamera;
    if (cam.isPerspectiveCamera && Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    const halfFovRad = (fov / 2) * (Math.PI / 180);
    const horizontalFov = Math.atan(Math.tan(halfFovRad) * size.width / Math.max(size.height, 1));
    const fitDistance = radius / Math.sin(Math.min(halfFovRad, horizontalFov));
    cam.near = radius / 100;
    cam.far = fitDistance * (2 + padding) + radius;
    cam.updateProjectionMatrix();
    targetRef.current = fitDistance * (1 + padding);
    if (!snappedRef.current) {
      cam.position.set(0, 0, targetRef.current);
      cam.lookAt(0, 0, 0);
      cam.updateProjectionMatrix();
      snappedRef.current = true;
    }
  }, [camera, size.width, size.height, radius, padding, fov]);

  useFrame(() => {
    if (!snappedRef.current) return;
    const cam = camera as THREE.PerspectiveCamera;
    const target = targetRef.current;
    const current = cam.position.z;
    const next = current + (target - current) * 0.12;
    if (Math.abs(next - target) > 0.001) {
      cam.position.z = next;
    } else {
      cam.position.z = target;
    }
    cam.lookAt(0, 0, 0);
    cam.updateProjectionMatrix();
  });

  return null;
}

interface EditorModelViewerProps {
  modelPath: string;
  color?: string;
  autoRotate?: boolean;
  rotationSpeed?: number;
  /** Breathing room around model (0 = tight, 0.55 = comfortable for editor). */
  padding?: number;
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
  onExportReady?: (exportApi: EditorModelViewerExportApi) => void;
  /** Baked decal atlas resolution; editor default 1024, smaller embeds can use {@link EMBED_TEXTURE_PREVIEW_SIZE}. */
  texturePreviewSize?: number;
  /** WebGL backing store scale; use `[1,1]` for small embeds. */
  canvasDpr?: number | [number, number];
  /** Called with bounding sphere radius once model loads. */
  onBoundsReady?: (radius: number) => void;
}

const EditorModelViewer = forwardRef<EditorModelViewerHandle, EditorModelViewerProps>(({
  modelPath,
  color = '#d1d1cf',
  autoRotate = true,
  rotationSpeed = 0.01,
  padding = 0.55,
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
  onExportReady,
  texturePreviewSize = EDITOR_TEXTURE_PREVIEW_SIZE,
  canvasDpr = [1, 2],
  onBoundsReady,
}, ref) => {
  const [hasError, setHasError] = useState(false);
  const [activeModelPath, setActiveModelPath] = useState(() => resolveRenderableModelPath(modelPath));
  const [isDragging, setIsDragging] = useState(false);
  const [lastMouse, setLastMouse] = useState({ x: 0, y: 0 });
  const [isMobile, setIsMobile] = useState(false);
  const [safariLite, setSafariLite] = useState(false);
  const [boundingRadius, setBoundingRadius] = useState(0);
  const updateBounds = useCallback((radius: number) => {
    setBoundingRadius(radius);
    onBoundsReady?.(radius);
  }, [onBoundsReady]);
  const rotationRef = useRef({ x: 0, y: 0 });
  const sceneRef = useRef<THREE.Object3D | null>(null);
  const uvModelKey = useMemo(() => resolveModelKey(modelPath), [modelPath]);
  const fallbackModelPath = useMemo(() => resolveFallbackModelPath(modelPath), [modelPath]);

  useEffect(() => {
    setHasError(false);
    setActiveModelPath(resolveRenderableModelPath(modelPath));
  }, [modelPath]);

  const handleModelError = useCallback(() => {
    if (fallbackModelPath && activeModelPath !== fallbackModelPath) {
      setActiveModelPath(fallbackModelPath);
      setHasError(false);
      return;
    }
    setHasError(true);
  }, [activeModelPath, fallbackModelPath]);

  useEffect(() => {
    setSafariLite(isSafari());
  }, []);

  useEffect(() => {
    if (!dragToRotate || !initialRotation) return;
    rotationRef.current.x = initialRotation.x;
    rotationRef.current.y = initialRotation.y;
  }, [dragToRotate, modelPath, initialRotation?.x, initialRotation?.y]);
  const textureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const webglCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const threeStateRef = useRef<{ gl: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.Camera } | null>(null);

  // Detect mobile for position adjustment
  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 768);
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  const waitForRender = useCallback(async () => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const state = threeStateRef.current;
    if (state) {
      state.gl.render(state.scene, state.camera);
    }
  }, []);

  const exportPreviewImages = useCallback(async () => {
    const canvas = webglCanvasRef.current;
    if (!canvas || !dragToRotate) {
      return [];
    }

    const modelKeys = Object.keys(MODEL_UV_PRINT_AREAS[uvModelKey] || { front: DEFAULT_UV_PRINT_AREA });
    const used = new Set<string>();
    (decals || []).forEach((d) => {
      if (d.texture && d.area) used.add(d.area);
    });
    (texts || []).forEach((t) => {
      if (t.content?.trim() && t.area) used.add(t.area);
    });

    const priorityOrder = ['front', 'brim', 'back', 'leftSleeve', 'rightSleeve'];
    const areasToCapture = priorityOrder.filter((a) => used.has(a) && modelKeys.includes(a));
    if (areasToCapture.length === 0) {
      return [];
    }

    const originalRotation = { ...rotationRef.current };
    const captures: Array<{ name: string; dataUrl: string }> = [];

    const captureHighResPng = (): string => {
      const state = threeStateRef.current;
      if (!state) return '';
      const gl = state.gl as THREE.WebGLRenderer;
      const dom = gl.domElement;
      const prevW = dom.width;
      const prevH = dom.height;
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
      captures.push({
        name: area,
        dataUrl: captureHighResPng(),
      });
    }

    rotationRef.current = originalRotation;
    await waitForRender();
    return captures;
  }, [dragToRotate, uvModelKey, waitForRender, decals, texts]);

  const exportPrintZones = useCallback(async () => {
    const modelAreas = MODEL_UV_PRINT_AREAS[uvModelKey] || { front: DEFAULT_UV_PRINT_AREA };
    const usedAreas = new Set<string>();

    (decals || []).forEach((decal) => {
      if (decal.texture && decal.area) {
        usedAreas.add(decal.area);
      }
    });

    (texts || []).forEach((text) => {
      if (text.content?.trim() && text.area) {
        usedAreas.add(text.area);
      }
    });

    const areasToExport = Array.from(usedAreas).filter((areaName) => Boolean(modelAreas[areaName]));
    if (areasToExport.length === 0) {
      return [];
    }

    const sourceCanvas = document.createElement('canvas');
    sourceCanvas.width = PRINT_ATLAS_SOURCE_SIZE;
    sourceCanvas.height = PRINT_ATLAS_SOURCE_SIZE;
    const sourceCtx = sourceCanvas.getContext('2d');
    if (!sourceCtx) {
      return [];
    }

    sourceCtx.clearRect(0, 0, sourceCanvas.width, sourceCanvas.height);

    const loadImage = (src: string) =>
      new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
        img.src = src;
      });

    for (const decal of decals || []) {
      if (!decal.texture || !decal.area || !usedAreas.has(decal.area)) {
        continue;
      }
      try {
        const img = await loadImage(decal.texture);
        drawDecalToCanvas(sourceCtx, img, decal, uvModelKey);
      } catch {
        // Skip failed image decode and continue exporting other areas
      }
    }

    (texts || []).forEach((text) => {
      if (!text.content?.trim() || !usedAreas.has(text.area)) {
        return;
      }
      drawTextToCanvas(sourceCtx, text, uvModelKey);
    });

    const zones: Array<{ name: string; dataUrl: string; widthCm: number; heightCm: number }> = [];

    areasToExport.forEach((areaName) => {
      const area = modelAreas[areaName] || DEFAULT_UV_PRINT_AREA;
      const dims = uvModelKey.includes('/badge') ? { widthCm: 5.8, heightCm: 5.8 } : PRINT_ZONE_DIMENSIONS_CM[areaName] || PRINT_ZONE_DIMENSIONS_CM.front;
      const exportCanvas = document.createElement('canvas');
      exportCanvas.width = Math.round((dims.widthCm / 2.54) * PRINT_EXPORT_DPI);
      exportCanvas.height = Math.round((dims.heightCm / 2.54) * PRINT_EXPORT_DPI);

      const ctx = exportCanvas.getContext('2d');
      if (!ctx) {
        return;
      }

      const sourceX = area.uMin * sourceCanvas.width;
      const sourceY = (1 - area.vMax) * sourceCanvas.height;
      const sourceWidth = (area.uMax - area.uMin) * sourceCanvas.width;
      const sourceHeight = (area.vMax - area.vMin) * sourceCanvas.height;

      drawPrintZone(ctx, sourceCanvas, sourceX, sourceY, sourceWidth, sourceHeight, uvModelKey);

      // UV compensation flips are needed for 3D rendering, but print files should be
      // in natural orientation (same visual direction as in editor input).
      const flip = MODEL_UV_FLIP[uvModelKey]?.[areaName] ?? DEFAULT_FLIP;
      if (flip.flipX || flip.flipY) {
        const correctedCanvas = document.createElement('canvas');
        correctedCanvas.width = exportCanvas.width;
        correctedCanvas.height = exportCanvas.height;
        const correctedCtx = correctedCanvas.getContext('2d');
        if (correctedCtx) {
          correctedCtx.save();
          correctedCtx.translate(flip.flipX ? correctedCanvas.width : 0, flip.flipY ? correctedCanvas.height : 0);
          correctedCtx.scale(flip.flipX ? -1 : 1, flip.flipY ? -1 : 1);
          correctedCtx.drawImage(exportCanvas, 0, 0);
          correctedCtx.restore();
          ctx.clearRect(0, 0, exportCanvas.width, exportCanvas.height);
          ctx.drawImage(correctedCanvas, 0, 0);
        }
      }

      zones.push({
        name: areaName,
        dataUrl: exportCanvas.toDataURL('image/png'),
        widthCm: dims.widthCm,
        heightCm: dims.heightCm,
      });
    });

    return zones;
  }, [uvModelKey, decals, texts]);

  // Export function
  const exportGLTF = useCallback(async () => {
    console.log('exportGLTF called, sceneRef:', sceneRef.current);
    if (!sceneRef.current) {
      console.error('Scene not ready for export');
      return;
    }

    try {
      const exporter = new GLTFExporter();
      console.log('Starting export...');
      const result = await exporter.parseAsync(sceneRef.current, { binary: false });
      console.log('Export result:', result);
      
      const output = JSON.stringify(result, null, 2);
      const blob = new Blob([output], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      
      const link = document.createElement('a');
      link.href = url;
      link.download = 'custom-product.gltf';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      
      URL.revokeObjectURL(url);
      console.log('Download triggered');
    } catch (error) {
      console.error('Error exporting GLTF:', error);
    }
  }, []);

  // Expose export function via ref
  useImperativeHandle(ref, () => ({
    exportGLTF,
    exportPreviewImages,
    exportPrintZones,
  }), [exportGLTF, exportPreviewImages, exportPrintZones]);

  // Stable bridge: parent callbacks + inline onExportReady change identity every render; export fns
  // also change when decals/texts change — re-calling onExportReady each time caused setState loops.
  const latestExportRef = useRef<EditorModelViewerExportApi>({
    exportGLTF,
    exportPreviewImages,
    exportPrintZones,
  });
  latestExportRef.current = { exportGLTF, exportPreviewImages, exportPrintZones };

  const stableExportApi = useMemo<EditorModelViewerExportApi>(
    () => ({
      exportGLTF: () => latestExportRef.current.exportGLTF(),
      exportPreviewImages: () => latestExportRef.current.exportPreviewImages(),
      exportPrintZones: () => latestExportRef.current.exportPrintZones(),
    }),
    []
  );

  const onExportReadyRef = useRef(onExportReady);
  onExportReadyRef.current = onExportReady;

  useEffect(() => {
    onExportReadyRef.current?.(stableExportApi);
  }, [stableExportApi]);

  useEffect(() => {
    setHasError(false);
  }, [modelPath]);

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

  if (hasError) {
    return (
      <div className={`flex items-center justify-center bg-zinc-100 rounded-xl ${className}`}>
        <div className="text-center p-6">
          <div className="text-4xl mb-2">📦</div>
          <p className="text-zinc-500 text-sm">Model nije dostupan</p>
        </div>
      </div>
    );
  }



  const errorFallback = (
    <div className={`flex items-center justify-center bg-zinc-100 rounded-xl ${className}`}>
      <div className="text-center p-6">
        <div className="text-4xl mb-2">📦</div>
        <p className="text-zinc-500 text-sm">Model nije dostupan</p>
      </div>
    </div>
  );

  return (
    <ModelErrorBoundary
      key={activeModelPath}
      fallback={errorFallback}
      onError={handleModelError}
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
      {!boundingRadius && <div className="pointer-events-none absolute inset-0 z-10 grid place-content-center" role="status" aria-label="Učitavanje 3D modela"><Loader2 className="animate-spin text-violet-400" /></div>}
      <Canvas
        key={`${activeModelPath}-${texturePreviewSize}-${Array.isArray(canvasDpr) ? canvasDpr.join(',') : canvasDpr}`}
        camera={{ position: [0, 0, 50], fov: 50 }}
        dpr={surfaceAspect(uvModelKey) !== 1 ? 2 : safariLite ? 1 : canvasDpr}
        onCreated={({ gl, scene, camera }) => {
          webglCanvasRef.current = gl.domElement;
          threeStateRef.current = { gl, scene, camera };
        }}
        gl={{ 
          antialias: true, 
          alpha: true,
          preserveDrawingBuffer: true,
          powerPreference: safariLite ? 'default' : 'high-performance',
        }}
      >
        <Suspense fallback={null}>
          <CameraController radius={boundingRadius} padding={padding} />
          
          {/* Lighting — far behind and above the model for subtle backlit look */}
          <ambientLight intensity={0.3} />
          <directionalLight position={[5, 6, -12]} intensity={0.8} />
          <directionalLight position={[-5, 6, -10]} intensity={0.4} />
          
          {/* Purple rim light for brand effect — far behind the model */}
          <pointLight position={[-4, 2, -10]} intensity={2} color="#7c3aed" distance={15} />
          <pointLight position={[4, 2, -10]} intensity={1.2} color="#7c3aed" distance={15} />
          
          <ModelWithDecal 
            modelPath={activeModelPath}
            uvModelPath={uvModelKey}
            color={color} 
            autoRotate={dragToRotate ? false : autoRotate}
            rotationSpeed={rotationSpeed}
            dragRotate={dragToRotate}
            rotationRef={rotationRef}
            targetRotation={targetRotation}
            initialRotation={initialRotation}
            decals={decals}
            texts={texts}
            onSceneReady={(scene) => { sceneRef.current = scene; }}
            onTextureCanvasReady={(canvas) => { textureCanvasRef.current = canvas; }}
            texturePreviewSize={texturePreviewSize}
            onBoundsReady={updateBounds}
          />
          
          {interactive && !dragToRotate && (
            <OrbitControls
              enablePan={false}
              enableZoom={enableZoom}
              autoRotate={false}
              target={[0, 0, 0]}
            />
          )}
          
          <hemisphereLight args={["#ffffff", "#b5bfd0", 1.3]} />
          <Environment resolution={64} frames={1}>
            <color attach="background" args={["#80818b"]} />
            <Lightformer position={[0, 4, 3]} rotation={[-Math.PI / 3, 0, 0]} scale={[6, 3, 1]} intensity={3} />
            <Lightformer position={[-4, 0, 0]} rotation={[0, Math.PI / 2, 0]} scale={[2, 5, 1]} intensity={2} />
          </Environment>
        </Suspense>
      </Canvas>
      </div>
    </ModelErrorBoundary>
  );
});

EditorModelViewer.displayName = 'EditorModelViewer';

export default EditorModelViewer;