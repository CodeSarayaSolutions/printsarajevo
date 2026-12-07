'use client';

import React, { useRef, useEffect, useState, forwardRef, useImperativeHandle, useCallback } from 'react';
import { Stage, Layer, Group, Image as KonvaImage, Text as KonvaText, Transformer, Rect } from 'react-konva';
import Konva from 'konva';

export interface CanvasElement {
  id: string;
  type: 'image' | 'text';
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  src?: string;
  text?: string;
  fontSize?: number;
  fontFamily?: string;
  fontStyle?: string;
  fill?: string;
  autoFit?: boolean;
}

export interface PosterCanvasHandle {
  exportImage: () => string | null;
  getElements: () => CanvasElement[];
  getCanvasArea: () => { x: number; y: number; width: number; height: number };
}

interface PosterCanvasProps {
  orientation: 'vertical' | 'horizontal';
  paperRatio: number;
  elements: CanvasElement[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onElementsChange: (elements: CanvasElement[], pushHistory?: boolean) => void;
  sizeLabel?: string;
}

const FRAME_PADDING = 6;
const FRAME_COLOR = '#2a2a2a';
const CANVAS_BG = '#ffffff';

const PosterCanvas = forwardRef<PosterCanvasHandle, PosterCanvasProps>(
  ({ orientation, paperRatio, elements, selectedId, onSelect, onElementsChange, sizeLabel }, ref) => {
    const stageRef = useRef<Konva.Stage>(null);
    const transformerRef = useRef<Konva.Transformer>(null);
    const containerRef = useRef<HTMLDivElement>(null);

    const [loadedImages, setLoadedImages] = useState<Record<string, HTMLImageElement>>({});
    const [stageSize, setStageSize] = useState({ width: 600, height: 800 });
    const [canvasArea, setCanvasArea] = useState({ x: 100, y: 100, width: 400, height: 600 });
    const canvasAreaRef = useRef(canvasArea);
    canvasAreaRef.current = canvasArea;
    const elementsRef = useRef(elements);
    elementsRef.current = elements;
    const onElementsChangeRef = useRef(onElementsChange);
    onElementsChangeRef.current = onElementsChange;

    // Calculate stage (full container) + canvas area (centered, smaller)
    useEffect(() => {
      const updateSize = () => {
        if (!containerRef.current) return;
        const cw = containerRef.current.clientWidth;
        const ch = containerRef.current.clientHeight;

        // Stage fills the container
        setStageSize({ width: cw, height: ch });

        // Poster: centered canvas with paper ratio
        const ratio = orientation === 'vertical' ? paperRatio : 1 / paperRatio;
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
      };

      updateSize();
      const observer = new ResizeObserver(updateSize);
      if (containerRef.current) observer.observe(containerRef.current);
      return () => observer.disconnect();
    }, [orientation, paperRatio]);

    // Load element images — auto-fit on load if flagged
    useEffect(() => {
      elements
        .filter(e => e.type === 'image' && e.src && !loadedImages[e.id])
        .forEach(el => {
          const img = new window.Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            setLoadedImages(prev => ({ ...prev, [el.id]: img }));
            // If autoFit, immediately resize to cover the canvas area
            if (el.autoFit) {
              const area = canvasAreaRef.current;
              // Cover-fit to canvas
              const width = 420;
              const height = width * area.height / area.width;
              const ratio = Math.max(width / img.naturalWidth, height / img.naturalHeight);
              const w = Math.round(img.naturalWidth * ratio);
              const h = Math.round(img.naturalHeight * ratio);
              const fitted: CanvasElement = {
                ...el,
                width: w,
                height: h,
                x: Math.round((width - w) / 2),
                y: Math.round((height - h) / 2),
                autoFit: false,
              };
              onElementsChangeRef.current(
                elementsRef.current.map(e => e.id === el.id ? fitted : e),
                true
              );
            }
          };
          img.src = el.src!;
        });
    }, [elements, loadedImages]);

    // Update transformer when selection changes
    useEffect(() => {
      if (!transformerRef.current || !stageRef.current) return;
      if (selectedId) {
        const node = stageRef.current.findOne(`#${selectedId}`);
        if (node) {
          transformerRef.current.nodes([node]);
          transformerRef.current.getLayer()?.batchDraw();
        } else {
          transformerRef.current.nodes([]);
          transformerRef.current.getLayer()?.batchDraw();
        }
      } else {
        transformerRef.current.nodes([]);
        transformerRef.current.getLayer()?.batchDraw();
      }
    }, [selectedId, elements, canvasArea]);

    // Export — hide transformer and overlay for clean output
    useImperativeHandle(ref, () => ({
      exportImage: () => {
        if (!stageRef.current || !transformerRef.current) return null;
        const prevNodes = transformerRef.current.nodes();
        transformerRef.current.nodes([]);
        transformerRef.current.getLayer()?.batchDraw();
        const guides = stageRef.current.findOne(".guides");
        guides?.hide();
        const url = stageRef.current.toDataURL({
          x: canvasArea.x,
          y: canvasArea.y,
          width: canvasArea.width,
          height: canvasArea.height,
          pixelRatio: 2,
        });
        guides?.show();
        transformerRef.current.nodes(prevNodes);
        transformerRef.current.getLayer()?.batchDraw();
        return url;
      },
      getElements: () => elements,
      getCanvasArea: () => canvasArea,
    }), [canvasArea, elements]);

    const handleDragEnd = useCallback((id: string, e: Konva.KonvaEventObject<DragEvent>) => {
      const node = e.target;
      const updated = elements.map(el => {
        if (el.id !== id) return el;
        let newX = node.x();
        let newY = node.y();
        return { ...el, x: newX, y: newY };
      });
      onElementsChange(updated, true);
    }, [elements, onElementsChange, canvasArea]);

    const handleTransformEnd = useCallback((id: string, e: Konva.KonvaEventObject<Event>) => {
      const node = e.target;
      const sx = node.scaleX();
      const sy = node.scaleY();
      node.scaleX(1);
      node.scaleY(1);
      const updated = elements.map(el => {
        if (el.id !== id) return el;
        // For text: scale fontSize instead of width/height
        if (el.type === 'text') {
          const scale = Math.max(Math.abs(sx), Math.abs(sy));
          return {
            ...el,
            x: node.x(),
            y: node.y(),
            fontSize: Math.max(8, Math.round((el.fontSize || 32) * scale)),
            rotation: node.rotation(),
          };
        }
        const newW = Math.max(20, node.width() * sx);
        const newH = Math.max(20, node.height() * sy);
        let newX = node.x();
        let newY = node.y();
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
    }, [elements, onElementsChange, canvasArea]);

    // Deselect on background/frame click
    const handleStageClick = useCallback((e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
      const name = e.target.name();
      if (
        e.target === stageRef.current ||
        name === 'frame' ||
        name === 'poster-canvas'
      ) {
        onSelect(null);
      }
    }, [onSelect]);

    return (
      <div ref={containerRef} className="w-full h-full flex items-center justify-center">
        <Stage
          ref={stageRef}
          width={stageSize.width}
          height={stageSize.height}
          onClick={handleStageClick}
          onTap={handleStageClick}
        >
          {/* Layer 1: Frame border + white canvas */}
          <Layer>
            <Rect
              x={canvasArea.x - FRAME_PADDING} y={canvasArea.y - FRAME_PADDING}
              width={canvasArea.width + FRAME_PADDING * 2} height={canvasArea.height + FRAME_PADDING * 2}
              fill={FRAME_COLOR}
              cornerRadius={2}
              shadowColor="rgba(0,0,0,0.5)"
              shadowBlur={20}
              shadowOffsetX={3}
              shadowOffsetY={5}
              name="frame"
            />
            <Rect
              x={canvasArea.x} y={canvasArea.y}
              width={canvasArea.width} height={canvasArea.height}
              fill={CANVAS_BG}
              name="poster-canvas"
            />
          </Layer>

          {/* Layer 2: User elements — clipped to canvas area for visual masking */}
          <Layer
            clipX={canvasArea.x}
            clipY={canvasArea.y}
            clipWidth={canvasArea.width}
            clipHeight={canvasArea.height}
          >
            <Group x={canvasArea.x} y={canvasArea.y} scaleX={canvasArea.width / 420} scaleY={canvasArea.width / 420}>
            {elements.map((el) => {
              const isSel = selectedId === el.id;
              if (el.type === 'image' && loadedImages[el.id]) {
                return (
                  <KonvaImage
                    key={el.id}
                    id={el.id}
                    image={loadedImages[el.id]}
                    x={el.x}
                    y={el.y}
                    width={el.width}
                    height={el.height}
                    rotation={el.rotation}
                    draggable={isSel}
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
                    x={el.x}
                    y={el.y}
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
            </Group>
          </Layer>

          {/* Layer 3: Dashed print area border + size labels */}
          <Layer name="guides" listening={false}>
            {/* Dashed border around print area */}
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
            {/* Size label above print area (horizontal dimension) */}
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
            {/* Size label to the left of print area (vertical dimension) — rotated */}
            {sizeLabel && (
              <KonvaText
                x={canvasArea.x - 22}
                y={canvasArea.y + canvasArea.height / 2 + (canvasArea.height / 2)}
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

          {/* Layer 4: Transformer — always on top */}
          <Layer>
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
                'top-left', 'top-right', 'bottom-left', 'bottom-right',
                'middle-left', 'middle-right', 'top-center', 'bottom-center',
              ]}
            />
          </Layer>
        </Stage>
      </div>
    );
  }
);

PosterCanvas.displayName = 'PosterCanvas';

export default function PosterCanvasWithRef({canvasRef, ...props}: PosterCanvasProps & { canvasRef: React.Ref<PosterCanvasHandle> }) {
  return <PosterCanvas ref={canvasRef} {...props} />;
}
