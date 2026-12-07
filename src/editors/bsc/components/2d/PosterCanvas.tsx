'use client';

import React, { useRef, useEffect, useState, useMemo, forwardRef, useImperativeHandle, useCallback } from 'react';
import { Stage, Layer, Image as KonvaImage, Text as KonvaText, Transformer, Rect, Group } from 'react-konva';
import Konva from 'konva';
import {
  muralLayoutPixels,
  innerWallFramePixels,
  clampPanZoom,
  defaultWallpaperPanZoom,
  pxPerCmForTileModel,
  type WallpaperPanZoom,
} from '@/editors/bsc/lib/wallpaper-transform';

export interface CanvasElement {
  id: string;
  type: 'image' | 'text';
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  /** Editor preview only (downscaled blob URL). */
  src?: string;
  /** Full-res public URL in storage — used for orders, save, print. */
  fullImageUrl?: string;
  /** Original file pixel size (print file); used for wallpaper cm math when src is preview. */
  sourceWidth?: number;
  sourceHeight?: number;
  /** From upload `File.type` when available — quality hints only. */
  sourceMime?: string;
  text?: string;
  fontSize?: number;
  fontFamily?: string;
  fontStyle?: string;
  fill?: string;
  autoFit?: boolean;
}

export interface PosterCanvasHandle {
  exportImage: () => string | null;
  exportThumbnail: (maxDim?: number) => string | null;
  getElements: () => CanvasElement[];
  getCanvasArea: () => { x: number; y: number; width: number; height: number };
}

interface PosterCanvasProps {
  orientation: 'vertical' | 'horizontal';
  elements: CanvasElement[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onElementsChange: (elements: CanvasElement[], pushHistory?: boolean) => void;
  sizeLabel?: string;
  productType?: 'poster' | 'wallpaper';
  wallDimsCm?: { width: number; height: number };
  wallpaperMode?: 'repeat' | 'mural';
  wallpaperPanZoom?: WallpaperPanZoom;
  onWallpaperPanZoomChange?: (next: WallpaperPanZoom) => void;

}

const FRAME_PADDING = 6;
const FRAME_COLOR = '#2a2a2a';
const CANVAS_BG = '#ffffff';

/** Real print pixel dimensions — preview bitmap may be smaller but same aspect ratio. */
function printPixelSize(el: CanvasElement, img: HTMLImageElement): { w: number; h: number } {
  if (el.type !== 'image') return { w: img.naturalWidth, h: img.naturalHeight };
  return {
    w: el.sourceWidth ?? img.naturalWidth,
    h: el.sourceHeight ?? img.naturalHeight,
  };
}

/** Same element id can switch src (blob → URL); cache must be per (id, src). Separator cannot appear in URLs. */
const IMG_CACHE_SEP = '\u001e';
function imageCacheKey(id: string, src: string): string {
  return `${id}${IMG_CACHE_SEP}${src}`;
}

/** `batchDraw()` schedules on rAF; use before `toDataURL` so the canvas matches React state. */
function syncDrawStageLayers(stage: Konva.Stage) {
  stage.getLayers().forEach((layer) => {
    layer.draw();
  });
}

const PosterCanvas = forwardRef<PosterCanvasHandle, PosterCanvasProps>(
  (
    {
      orientation,
      elements,
      selectedId,
      onSelect,
      onElementsChange,
      sizeLabel,
      productType = 'poster',
      wallDimsCm,
      wallpaperMode = 'mural',
      wallpaperPanZoom,
      onWallpaperPanZoomChange,
    },
    ref
  ) => {
    const stageRef = useRef<Konva.Stage>(null);
    const transformerRef = useRef<Konva.Transformer>(null);
    const containerRef = useRef<HTMLDivElement>(null);

    const [loadedImages, setLoadedImages] = useState<Record<string, HTMLImageElement>>({});
    const [stageSize, setStageSize] = useState({ width: 600, height: 800 });
    const [canvasArea, setCanvasArea] = useState({ x: 100, y: 100, width: 400, height: 600 });
    const [overlayImg, setOverlayImg] = useState<HTMLImageElement | null>(null);
    const overlayLayerRef = useRef<Konva.Layer>(null);
    const canvasAreaRef = useRef(canvasArea);
    canvasAreaRef.current = canvasArea;
    const elementsRef = useRef(elements);
    elementsRef.current = elements;
    const onElementsChangeRef = useRef(onElementsChange);
    onElementsChangeRef.current = onElementsChange;

    const panZoom = wallpaperPanZoom ?? defaultWallpaperPanZoom();

    // Calculate stage (full container) + canvas area (centered, smaller)
    useEffect(() => {
      const updateSize = () => {
        if (!containerRef.current) return;
        const cw = containerRef.current.clientWidth;
        const ch = containerRef.current.clientHeight;

        setStageSize({ width: cw, height: ch });

        if (productType === 'wallpaper') {
          const isMobile = cw < 1024;
          const padTop = isMobile ? 12 : 0;
          const padBottom = isMobile ? 12 : 0;
          const availW = cw;
          const availH = ch - padTop - padBottom;
          const isLandscape = orientation === 'horizontal';
          const imgW = isLandscape ? 1536 : 1024;
          const imgH = isLandscape ? 1024 : 1536;
          const fitScale = Math.min(availW / imgW, availH / imgH);
          const overlayW = Math.round(imgW * fitScale);
          const overlayH = Math.round(imgH * fitScale);
          const overlayX = Math.round((cw - overlayW) / 2);
          const overlayY = padTop + Math.round((availH - overlayH) / 2);
          const wallFraction = isLandscape ? 0.746 : 0.662;
          const wallH = Math.round(overlayH * wallFraction);

          setCanvasArea({
            x: overlayX,
            y: overlayY,
            width: overlayW,
            height: wallH,
          });
        } else {
          const ratio = orientation === 'vertical' ? 2 / 3 : 3 / 2;
          const scale = 0.55;
          const aw = cw * scale;
          const ah = ch * scale;

          let canvasW: number, canvasH: number;
          if (aw / ah > ratio) {
            canvasH = ah;
            canvasW = canvasH * ratio;
          } else {
            canvasW = aw;
            canvasH = canvasW / ratio;
          }
          canvasW = Math.max(140, canvasW);
          canvasH = Math.max(140, canvasH);

          const cx = Math.round((cw - canvasW) / 2);
          const cy = Math.round((ch - canvasH) / 2);
          setCanvasArea({ x: cx, y: cy, width: canvasW, height: canvasH });
        }
      };

      updateSize();
      window.addEventListener('resize', updateSize);
      return () => window.removeEventListener('resize', updateSize);
    }, [orientation, productType]);

    const wallFrame = useMemo(() => {
      if (productType !== 'wallpaper') {
        return { x: canvasArea.x, y: canvasArea.y, width: canvasArea.width, height: canvasArea.height };
      }
      const wcm = wallDimsCm?.width ?? 300;
      const hcm = wallDimsCm?.height ?? 250;
      const wallAspect = wcm > 0 && hcm > 0 ? wcm / hcm : 300 / 250;
      return innerWallFramePixels({
        outerX: canvasArea.x,
        outerY: canvasArea.y,
        outerW: canvasArea.width,
        outerH: canvasArea.height,
        wallAspect,
      });
    }, [productType, canvasArea, wallDimsCm]);

    const wallFrameRef = useRef(wallFrame);
    wallFrameRef.current = wallFrame;

    /** Prevents overlapping export/thumbnail captures (flushSync + Konva draw must stay paired). */
    const wallpaperCaptureInProgressRef = useRef(false);

    // Load room overlay image for wallpaper mode
    const isLandscapeOverlay = orientation === 'horizontal';
    useEffect(() => {
      if (productType !== 'wallpaper') {
        setOverlayImg(null);
        return;
      }
      const img = new window.Image();
      img.crossOrigin = 'anonymous';
      img.src = isLandscapeOverlay
        ? '/bsc/2d-Editor-Wallpaper-Background/Wallpaper-16x9-transparentbg.png'
        : '/bsc/2d-Editor-Wallpaper-Background/Wallpaper-9x16-transparentbg.png';
      img.onload = () => setOverlayImg(img);
      return () => { img.onload = null; };
    }, [productType, isLandscapeOverlay]);

    // Keep the furniture proportional. Align the photographed floor with the
    // bottom of the actual print frame and crop the room to the same width.
    const overlayDims = overlayImg && {
      x: canvasArea.x,
      y: wallFrame.y + wallFrame.height - canvasArea.height,
      width: canvasArea.width,
      height: canvasArea.width * overlayImg.naturalHeight / overlayImg.naturalWidth,
    };

    // Load element images — auto-fit on load if flagged
    useEffect(() => {
      elements
        .filter((e) => e.type === 'image' && e.src && !loadedImages[imageCacheKey(e.id, e.src)])
        .forEach((el) => {
          const src = el.src!;
          const cacheKey = imageCacheKey(el.id, src);
          const img = new window.Image();
          img.onerror = () => {
            console.warn(
              '[PosterCanvas] Image failed to load (invalid URL, revoked blob, too large, or network):',
              src.slice(0, 120)
            );
          };
          img.onload = () => {
            setLoadedImages((prev) => {
              const next = { ...prev };
              const prefix = `${el.id}${IMG_CACHE_SEP}`;
              for (const k of Object.keys(next)) {
                if (k.startsWith(prefix) && k !== cacheKey) delete next[k];
              }
              next[cacheKey] = img;
              return next;
            });
            if (el.autoFit) {
              const wf = wallFrameRef.current;

              if (productType === 'wallpaper') {
                if (wallpaperMode === 'repeat' && wallDimsCm && wallDimsCm.width > 0 && wallDimsCm.height > 0) {
                  const { w: srcW, h: srcH } = printPixelSize(el, img);
                  const pxPerCm = pxPerCmForTileModel();
                  const tileCmW = srcW / pxPerCm;
                  const tileCmH = srcH / pxPerCm;
                  const pxPerCmX = wf.width / wallDimsCm.width;
                  const pxPerCmY = wf.height / wallDimsCm.height;
                  const tileW = Math.round(tileCmW * pxPerCmX);
                  const tileH = Math.round(tileCmH * pxPerCmY);
                  const fitted: CanvasElement = {
                    ...el,
                    width: tileW,
                    height: tileH,
                    x: 0,
                    y: 0,
                    autoFit: false,
                  };
                  onElementsChangeRef.current(
                    elementsRef.current.map((e) => (e.id === el.id ? fitted : e)),
                    true
                  );
                } else if (productType === 'wallpaper' && wallpaperMode === 'mural') {
                  const fitted: CanvasElement = {
                    ...el,
                    x: 0,
                    y: 0,
                    width: Math.max(1, el.sourceWidth ?? img.naturalWidth),
                    height: Math.max(1, el.sourceHeight ?? img.naturalHeight),
                    autoFit: false,
                  };
                  onElementsChangeRef.current(
                    elementsRef.current.map((e) => (e.id === el.id ? fitted : e)),
                    true
                  );
                }
              } else {
                const area = canvasAreaRef.current;
                const ratio = Math.max(area.width / img.naturalWidth, area.height / img.naturalHeight);
                const w = Math.round(img.naturalWidth * ratio);
                const h = Math.round(img.naturalHeight * ratio);
                const fitted: CanvasElement = {
                  ...el,
                  width: w,
                  height: h,
                  x: Math.round((area.width - w) / 2),
                  y: Math.round((area.height - h) / 2),
                  autoFit: false,
                };
                onElementsChangeRef.current(
                  elementsRef.current.map((e) => (e.id === el.id ? fitted : e)),
                  true
                );
              }
            }
          };
          img.src = src;
        });
    }, [elements, loadedImages, productType, wallpaperMode, wallDimsCm]);

    // Refit repeat tiles only when wall dimensions or mode change (mural uses pan/zoom, not element geometry)
    const prevWallDimsRef = useRef(wallDimsCm);
    const prevWallpaperModeRef = useRef(wallpaperMode);
    useEffect(() => {
      if (productType !== 'wallpaper' || wallpaperMode !== 'repeat') {
        prevWallDimsRef.current = wallDimsCm;
        prevWallpaperModeRef.current = wallpaperMode;
        return;
      }
      const prev = prevWallDimsRef.current;
      const prevMode = prevWallpaperModeRef.current;
      const dimsChanged = !prev || !wallDimsCm || prev.width !== wallDimsCm?.width || prev.height !== wallDimsCm?.height;
      const modeChanged = prevMode !== wallpaperMode;
      if (!dimsChanged && !modeChanged) return;
      prevWallDimsRef.current = wallDimsCm;
      prevWallpaperModeRef.current = wallpaperMode;

      const wf = wallFrameRef.current;
      const currentElements = elementsRef.current;
      const imageElements = currentElements.filter(
        (e) => e.type === 'image' && e.src && loadedImages[imageCacheKey(e.id, e.src)]
      );
      if (imageElements.length === 0) return;

      const updated = currentElements.map((el) => {
        if (el.type !== 'image' || !el.src) return el;
        const img = loadedImages[imageCacheKey(el.id, el.src)];
        if (!img) return el;
        if (!wallDimsCm || wallDimsCm.width <= 0 || wallDimsCm.height <= 0) return el;
        const { w: srcW, h: srcH } = printPixelSize(el, img);
        const pxPerCmTile = pxPerCmForTileModel();
        const tileCmW = srcW / pxPerCmTile;
        const tileCmH = srcH / pxPerCmTile;
        const pxPerCmX = wf.width / wallDimsCm.width;
        const pxPerCmY = wf.height / wallDimsCm.height;
        const tileW = Math.round(tileCmW * pxPerCmX);
        const tileH = Math.round(tileCmH * pxPerCmY);
        return { ...el, width: tileW, height: tileH, x: 0, y: 0, rotation: 0 };
      });

      onElementsChangeRef.current(updated, true);
    }, [wallDimsCm, productType, loadedImages, wallpaperMode]);

    useEffect(() => {
      if (!transformerRef.current || !stageRef.current) return;
      if (selectedId) {
        const selEl = elements.find((e) => e.id === selectedId);
        if (productType === 'wallpaper' && selEl?.type === 'image') {
          transformerRef.current.nodes([]);
          transformerRef.current.getLayer()?.batchDraw();
        } else {
          const node = stageRef.current.findOne(`#${selectedId}`);
          if (node) {
            transformerRef.current.nodes([node]);
            transformerRef.current.getLayer()?.batchDraw();
          } else {
            transformerRef.current.nodes([]);
            transformerRef.current.getLayer()?.batchDraw();
          }
        }
      } else {
        transformerRef.current.nodes([]);
        transformerRef.current.getLayer()?.batchDraw();
      }
    }, [selectedId, elements, productType, canvasArea]);

    const handleMuralDragMove = useCallback(
      (elId: string, e: Konva.KonvaEventObject<DragEvent>) => {
        if (!onWallpaperPanZoomChange || productType !== 'wallpaper' || wallpaperMode !== 'mural') return;
        const el = elementsRef.current.find((x) => x.id === elId);
        if (!el?.src) return;
        const img = loadedImages[imageCacheKey(elId, el.src)];
        if (!img) return;
        /** Always full wall frame — same coordinate model as print (`muralLayoutPixels` + cm wall). */
        const wf = wallFrameRef.current;
        const { w: srcW, h: srcH } = printPixelSize(el, img);
        const node = e.target as Konva.Image;
        const abs = node.getAbsolutePosition();
        const relX = abs.x - wf.x;
        const relY = abs.y - wf.y;
        const layForSize = muralLayoutPixels({
          frameW: wf.width,
          frameH: wf.height,
          srcW,
          srcH,
          panU: 0.5,
          panV: 0.5,
          zoom: panZoom.zoom,
        });
        const slackX = wf.width - layForSize.dispW;
        const slackY = wf.height - layForSize.dispH;
        const panU = Math.abs(slackX) > 1e-4 ? 1 - relX / slackX : 0.5;
        const panV = Math.abs(slackY) > 1e-4 ? 1 - relY / slackY : 0.5;
        onWallpaperPanZoomChange(clampPanZoom({ ...panZoom, panU, panV }));
      },
      [onWallpaperPanZoomChange, productType, wallpaperMode, loadedImages, panZoom]
    );

    useImperativeHandle(
      ref,
      () => ({
        exportImage: () => {
          if (!stageRef.current || !transformerRef.current) return null;
          if (wallpaperCaptureInProgressRef.current) return null;
          wallpaperCaptureInProgressRef.current = true;
          let url: string | null = null;
          try {
            syncDrawStageLayers(stageRef.current);
            const prevNodes = transformerRef.current.nodes();
            transformerRef.current.nodes([]);
            transformerRef.current.getLayer()?.draw();
            if (overlayLayerRef.current) {
              overlayLayerRef.current.visible(false);
              overlayLayerRef.current.draw();
            }
            const clip =
              productType === 'wallpaper'
                ? wallFrameRef.current
                : canvasAreaRef.current;
            let pixelRatio = 2;
            if (productType === 'wallpaper' && wallDimsCm && wallDimsCm.width > 0 && clip.width > 0) {
              const targetExportDPI = 100;
              const targetPxW = (wallDimsCm.width / 2.54) * targetExportDPI;
              const pr = targetPxW / clip.width;
              pixelRatio = Math.min(8, Math.max(2, pr));
            }
            try {
              syncDrawStageLayers(stageRef.current);
              url = stageRef.current.toDataURL({
                x: clip.x,
                y: clip.y,
                width: clip.width,
                height: clip.height,
                pixelRatio,
              });
            } finally {
              syncDrawStageLayers(stageRef.current);
              if (overlayLayerRef.current) {
                overlayLayerRef.current.visible(true);
                overlayLayerRef.current.draw();
              }
              transformerRef.current.nodes(prevNodes);
              transformerRef.current.getLayer()?.draw();
            }
          } finally {
            wallpaperCaptureInProgressRef.current = false;
          }
          return url;
        },
        exportThumbnail: (maxDim = 400) => {
          if (!stageRef.current || !transformerRef.current) return null;
          if (wallpaperCaptureInProgressRef.current) return null;
          wallpaperCaptureInProgressRef.current = true;
          let url: string | null = null;
          try {
            syncDrawStageLayers(stageRef.current);
            const prevNodes = transformerRef.current.nodes();
            transformerRef.current.nodes([]);
            transformerRef.current.getLayer()?.draw();
            if (overlayLayerRef.current) {
              overlayLayerRef.current.visible(false);
              overlayLayerRef.current.draw();
            }
            const clip =
              productType === 'wallpaper'
                ? wallFrameRef.current
                : canvasAreaRef.current;
            try {
              syncDrawStageLayers(stageRef.current);
              url = stageRef.current.toDataURL({
                x: clip.x,
                y: clip.y,
                width: clip.width,
                height: clip.height,
                pixelRatio: Math.min(1, maxDim / Math.max(clip.width, clip.height)),
                mimeType: 'image/jpeg',
                quality: 0.6,
              });
            } finally {
              syncDrawStageLayers(stageRef.current);
              if (overlayLayerRef.current) {
                overlayLayerRef.current.visible(true);
                overlayLayerRef.current.draw();
              }
              transformerRef.current.nodes(prevNodes);
              transformerRef.current.getLayer()?.draw();
            }
          } finally {
            wallpaperCaptureInProgressRef.current = false;
          }
          return url;
        },
        getElements: () => elements,
        getCanvasArea: () => canvasArea,
      }),
      [canvasArea, elements, productType, wallDimsCm, wallFrame]
    );

    const handleDragEnd = useCallback(
      (id: string, e: Konva.KonvaEventObject<DragEvent>) => {
        const node = e.target;
        const updated = elements.map((el) => {
          if (el.id !== id) return el;
          const newX = node.x() - canvasArea.x;
          const newY = node.y() - canvasArea.y;
          return { ...el, x: newX, y: newY };
        });
        onElementsChange(updated, true);
      },
      [elements, onElementsChange, canvasArea]
    );

    const handleTransformEnd = useCallback(
      (id: string, e: Konva.KonvaEventObject<Event>) => {
        const node = e.target;
        const sx = node.scaleX();
        const sy = node.scaleY();
        node.scaleX(1);
        node.scaleY(1);
        const updated = elements.map((el) => {
          if (el.id !== id) return el;
          if (el.type === 'text') {
            const scale = Math.max(Math.abs(sx), Math.abs(sy));
            return {
              ...el,
              x: node.x() - canvasArea.x,
              y: node.y() - canvasArea.y,
              fontSize: Math.max(8, Math.round((el.fontSize || 32) * scale)),
              rotation: node.rotation(),
            };
          }
          const newW = Math.max(20, node.width() * sx);
          const newH = Math.max(20, node.height() * sy);
          const newX = node.x() - canvasArea.x;
          const newY = node.y() - canvasArea.y;
          return {
            ...el,
            x: newX,
            y: newY,
            width: newW,
            height: newH,
            rotation: node.rotation(),
          };
        });
        onElementsChange(updated, true);
      },
      [elements, onElementsChange, canvasArea]
    );

    const handleStageClick = useCallback(
      (e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
        const name = e.target.name();
        if (e.target === stageRef.current || name === 'frame' || name === 'poster-canvas') {
          onSelect(null);
        }
      },
      [onSelect]
    );

    const clipWall = productType === 'wallpaper';

    return (
      <div ref={containerRef} className="w-full h-full flex items-center justify-center">
        <Stage
          ref={stageRef}
          width={stageSize.width}
          height={stageSize.height}
          onClick={handleStageClick}
          onTap={handleStageClick}
        >
          <Layer>
            {productType === 'poster' && (
              <Rect
                x={canvasArea.x - FRAME_PADDING}
                y={canvasArea.y - FRAME_PADDING}
                width={canvasArea.width + FRAME_PADDING * 2}
                height={canvasArea.height + FRAME_PADDING * 2}
                fill={FRAME_COLOR}
                cornerRadius={2}
                shadowColor="rgba(0,0,0,0.5)"
                shadowBlur={20}
                shadowOffsetX={3}
                shadowOffsetY={5}
                name="frame"
              />
            )}
            {productType === 'poster' && (
              <Rect
                x={canvasArea.x}
                y={canvasArea.y}
                width={canvasArea.width}
                height={canvasArea.height}
                fill={CANVAS_BG}
                name="poster-canvas"
              />
            )}
            {productType === 'wallpaper' && (
              <Rect
                x={0}
                y={0}
                width={stageSize.width}
                height={stageSize.height}
                fill="transparent"
                name="poster-canvas"
              />
            )}
          </Layer>

          <Layer
            clipX={clipWall ? wallFrame.x : canvasArea.x}
            clipY={clipWall ? wallFrame.y : canvasArea.y}
            clipWidth={clipWall ? wallFrame.width : canvasArea.width}
            clipHeight={clipWall ? wallFrame.height : canvasArea.height}
          >
            {elements.map((el) => {
              const isSel = selectedId === el.id;
              const imgKey = el.type === 'image' && el.src ? imageCacheKey(el.id, el.src) : '';
              if (el.type === 'image' && el.src && loadedImages[imgKey]) {
                if (productType === 'wallpaper' && wallpaperMode === 'repeat') {
                  const patImg = loadedImages[imgKey];
                  const wf = wallFrame;
                  const { w, h } = printPixelSize(el, patImg);
                  const pixelsPerCm = pxPerCmForTileModel();
                  const tileWidth = wallDimsCm?.width ? w / pixelsPerCm * wf.width / wallDimsCm.width : el.width;
                  const tileHeight = wallDimsCm?.height ? h / pixelsPerCm * wf.height / wallDimsCm.height : el.height;
                  return (
                    <Rect
                      key={el.id}
                      id={el.id}
                      x={wf.x}
                      y={wf.y}
                      width={wf.width}
                      height={wf.height}
                      fillPatternImage={patImg}
                      fillPatternRepeat="repeat"
                      fillPatternScaleX={tileWidth / patImg.naturalWidth}
                      fillPatternScaleY={tileHeight / patImg.naturalHeight}
                      listening={false}
                    />
                  );
                }

                if (productType === 'wallpaper' && wallpaperMode === 'mural') {
                  const img = loadedImages[imgKey];
                  const { w: srcW, h: srcH } = printPixelSize(el, img);
                  const wf = wallFrame;
                  const layout = muralLayoutPixels({
                    frameW: wf.width,
                    frameH: wf.height,
                    srcW,
                    srcH,
                    panU: panZoom.panU,
                    panV: panZoom.panV,
                    zoom: panZoom.zoom,
                  });
                  return (
                    <Group key={el.id} x={wf.x} y={wf.y}>
                      <KonvaImage
                        id={el.id}
                        image={img}
                        x={layout.x}
                        y={layout.y}
                        width={layout.dispW}
                        height={layout.dispH}
                        rotation={0}
                        draggable={!!onWallpaperPanZoomChange}
                        dragBoundFunc={(pos) => {
                          const wff = wallFrameRef.current;
                          const lay = muralLayoutPixels({
                            frameW: wff.width,
                            frameH: wff.height,
                            srcW,
                            srcH,
                            panU: panZoom.panU,
                            panV: panZoom.panV,
                            zoom: panZoom.zoom,
                          });
                          const minAbsX = wff.x + Math.min(0, wff.width - lay.dispW);
                          const maxAbsX = wff.x + Math.max(0, wff.width - lay.dispW);
                          const minAbsY = wff.y + Math.min(0, wff.height - lay.dispH);
                          const maxAbsY = wff.y + Math.max(0, wff.height - lay.dispH);
                          return {
                            x: Math.min(maxAbsX, Math.max(minAbsX, pos.x)),
                            y: Math.min(maxAbsY, Math.max(minAbsY, pos.y)),
                          };
                        }}
                        onDragMove={(e) => handleMuralDragMove(el.id, e)}
                        listening
                        onClick={() => onSelect(el.id)}
                        onTap={() => onSelect(el.id)}
                      />
                    </Group>
                  );
                }

                return (
                  <KonvaImage
                    key={el.id}
                    id={el.id}
                    image={loadedImages[imgKey]}
                    x={canvasArea.x + el.x}
                    y={canvasArea.y + el.y}
                    width={el.width}
                    height={el.height}
                    rotation={el.rotation}
                    draggable={false}
                    listening={productType !== 'wallpaper'}
                    onClick={() => onSelect(el.id)}
                    onTap={() => onSelect(el.id)}
                    onDragEnd={(e) => handleDragEnd(el.id, e)}
                    onTransformEnd={(e) => handleTransformEnd(el.id, e)}
                  />
                );
              }
              if (el.type === 'text') {
                return (
                  <KonvaText
                    key={el.id}
                    id={el.id}
                    x={canvasArea.x + el.x}
                    y={canvasArea.y + el.y}
                    text={el.text || ''}
                    fontSize={el.fontSize || 32}
                    fontFamily={el.fontFamily || 'Arial'}
                    fontStyle={el.fontStyle || 'normal'}
                    fill={el.fill || '#000000'}
                    rotation={el.rotation}
                    draggable={isSel}
                    onClick={() => onSelect(el.id)}
                    onTap={() => onSelect(el.id)}
                    onDragEnd={(e) => handleDragEnd(el.id, e)}
                    onTransformEnd={(e) => handleTransformEnd(el.id, e)}
                  />
                );
              }
              return null;
            })}
          </Layer>

          {productType === 'wallpaper' && overlayImg && overlayDims && (
            <Layer listening={false} ref={overlayLayerRef} clipX={wallFrame.x} clipY={wallFrame.y}
              clipWidth={wallFrame.width} clipHeight={wallFrame.height + overlayDims.height - canvasArea.height}>
              <KonvaImage
                image={overlayImg}
                x={overlayDims.x}
                y={overlayDims.y}
                width={overlayDims.width}
                height={overlayDims.height}
              />
            </Layer>
          )}

          {productType === 'poster' && (
            <Layer listening={false}>
              <Rect
                x={canvasArea.x}
                y={canvasArea.y}
                width={canvasArea.width}
                height={canvasArea.height}
                stroke="#22c55e"
                strokeWidth={1.5}
                dash={[6, 4]}
                fill="transparent"
              />
              {sizeLabel && (
                <KonvaText
                  x={canvasArea.x}
                  y={canvasArea.y - 24}
                  width={canvasArea.width}
                  text={sizeLabel.split(' \u00d7 ')[0] || sizeLabel}
                  fontSize={15}
                  fontFamily="Arial"
                  fontStyle="bold"
                  fill="#000000"
                  align="center"
                />
              )}
              {sizeLabel && (
                <KonvaText
                  x={canvasArea.x - 22}
                  y={canvasArea.y + canvasArea.height / 2 + canvasArea.height / 2}
                  rotation={-90}
                  text={sizeLabel.split(' \u00d7 ')[1] || ''}
                  fontSize={15}
                  fontFamily="Arial"
                  fontStyle="bold"
                  fill="#000000"
                  align="center"
                  width={canvasArea.height}
                />
              )}
            </Layer>
          )}

          <Layer
            {...(productType === 'wallpaper'
              ? {
                  clipX: wallFrame.x,
                  clipY: wallFrame.y,
                  clipWidth: wallFrame.width,
                  clipHeight: wallFrame.height,
                }
              : {})}
          >
            <Transformer
              ref={transformerRef}
              shouldOverdrawWholeArea={true}
              boundBoxFunc={(oldBox, newBox) => {
                if (newBox.width < 20 || newBox.height < 20) return oldBox;
                return newBox;
              }}
              anchorSize={10}
              anchorCornerRadius={5}
              borderStroke="#8b5cf6"
              borderStrokeWidth={2}
              anchorStroke="#8b5cf6"
              anchorFill="#1a1a2e"
              rotateEnabled={true}
              rotateAnchorOffset={24}
              enabledAnchors={[
                'top-left',
                'top-right',
                'bottom-left',
                'bottom-right',
                'middle-left',
                'middle-right',
                'top-center',
                'bottom-center',
              ]}
            />
          </Layer>
        </Stage>
      </div>
    );
  }
);

PosterCanvas.displayName = 'PosterCanvas';

export default PosterCanvas;
