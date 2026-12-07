/**
 * Shared wallpaper mural math — editor preview, persistence, and server export
 * must use the same formulas for identical output.
 *
 * ## Verification
 * Run `pnpm run verify-wallpaper` (`scripts/verify-wallpaper-export.ts`): it checks that
 * normalized framing matches across preview vs export pixel sizes, bounds editor‑cm vs
 * rounded‑px aspect drift, and checks Sharp’s integer layout vs float `muralLayoutPixels`.
 *
 * ## Vector inputs (SVG/PDF/AI)
 * Current pipeline is raster-first (browser decode + Sharp). Vector-through-RIP is not
 * implemented; layout lives here so a future vector export can reuse the same placement math.
 *
 * ## Print pixel size (all exports)
 *   outW = round((widthCm / 2.54) * printDpi)
 *   outH = round((heightCm / 2.54) * printDpi)
 * (1 in = 2.54 cm → cm → inches × DPI → pixels)
 *
 * ## Repeat tile physical size (editor + repeat export — separate from print canvas DPI)
 *   pxPerCm = WALLPAPER_REPEAT_TILE_MODEL_DPI / 2.54   (default model: 100 DPI)
 *   tileWidthCm = srcW / pxPerCm
 *   tileW_px_on_export = tileWidthCm * (outW / wallWidthCm)
 */

function parsePrintDpi(): number {
  const raw =
    (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_WALLPAPER_PRINT_DPI) ||
    (typeof process !== 'undefined' && process.env?.WALLPAPER_PRINT_DPI)
  const n = Number(raw)
  if (Number.isFinite(n) && n >= 72 && n <= 600) return Math.round(n)
  return 300
}

/** Single source of truth: validator UI, “required px”, and PNG export all use this DPI unless overridden via env. */
export const WALLPAPER_PRINT_DPI = parsePrintDpi()

/** @deprecated Use WALLPAPER_PRINT_DPI — kept for imports that expect old name */
export const WALLPAPER_VALIDATOR_DPI = WALLPAPER_PRINT_DPI

/** @deprecated Use WALLPAPER_PRINT_DPI */
export const WALLPAPER_EXPORT_DPI = WALLPAPER_PRINT_DPI

/**
 * Fixed DPI model for “how many cm one tile covers” in repeat mode (must match editor `PosterCanvas`).
 * Independent of {@link WALLPAPER_PRINT_DPI} (output file resolution).
 */
export const WALLPAPER_REPEAT_TILE_MODEL_DPI = 100

export function pxPerCmForTileModel(): number {
  return WALLPAPER_REPEAT_TILE_MODEL_DPI / 2.54
}

/** Minimum of (srcW/reqW, srcH/reqH) vs required pixels at print DPI — ≤1 means under-res. */
export function wallpaperResolutionRatio(
  srcW: number,
  srcH: number,
  widthCm: number,
  heightCm: number,
  dpi: number = WALLPAPER_PRINT_DPI
): { ratio: number; req: { width: number; height: number } } {
  const req = requiredPixelsForWallCm(widthCm, heightCm, dpi)
  const rx = srcW / Math.max(1, req.width)
  const ry = srcH / Math.max(1, req.height)
  return { ratio: Math.min(rx, ry), req }
}

export type WallpaperPanZoom = {
  /** 0 = left / top of slack, 1 = right / bottom, 0.5 = centered */
  panU: number
  panV: number
  /** 1 = minimum cover scale, 2 = 2× zoom-in */
  zoom: number
}

export function defaultWallpaperPanZoom(): WallpaperPanZoom {
  return { panU: 0.5, panV: 0.5, zoom: 1 }
}

export function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n))
}

export function clampWallpaperZoom(z: number): number {
  return Math.min(2, Math.max(1, z))
}

export function clampPanZoom(p: WallpaperPanZoom): WallpaperPanZoom {
  return {
    panU: clamp01(p.panU),
    panV: clamp01(p.panV),
    zoom: clampWallpaperZoom(p.zoom),
  }
}

/** Pixels needed to print a wall at integer DPI (independent axes). */
export function requiredPixelsForWallCm(
  widthCm: number,
  heightCm: number,
  dpi: number
): { width: number; height: number } {
  return {
    width: Math.max(1, Math.round((widthCm / 2.54) * dpi)),
    height: Math.max(1, Math.round((heightCm / 2.54) * dpi)),
  }
}

/**
 * Mural: cover-scale image inside frame, then apply zoom (≥1) and pan (0..1 along slack).
 * Returns image position and display size in the same coordinate system as frame (top-left origin).
 */
export function muralLayoutPixels(args: {
  frameW: number
  frameH: number
  srcW: number
  srcH: number
  panU: number
  panV: number
  zoom: number
}): { x: number; y: number; dispW: number; dispH: number; scale: number } {
  const { frameW, frameH, srcW, srcH } = args
  const u = clamp01(args.panU)
  const v = clamp01(args.panV)
  const z = clampWallpaperZoom(args.zoom)
  if (srcW <= 0 || srcH <= 0 || frameW <= 0 || frameH <= 0) {
    return { x: 0, y: 0, dispW: frameW, dispH: frameH, scale: 1 }
  }
  const base = Math.max(frameW / srcW, frameH / srcH)
  const scale = base * z
  const dispW = srcW * scale
  const dispH = srcH * scale
  const x = (frameW - dispW) * (1 - u)
  const y = (frameH - dispH) * (1 - v)
  return { x, y, dispW, dispH, scale }
}

/**
 * Fit inner rectangle with aspect ratio `wallAspect` inside outer rectangle (centered).
 */
export function innerWallFramePixels(args: {
  outerX: number
  outerY: number
  outerW: number
  outerH: number
  wallAspect: number
}): { x: number; y: number; width: number; height: number } {
  const { outerX, outerY, outerW, outerH, wallAspect } = args
  if (outerW <= 0 || outerH <= 0 || wallAspect <= 0) {
    return { x: outerX, y: outerY, width: outerW, height: outerH }
  }
  const outerAspect = outerW / outerH
  let w: number
  let h: number
  if (outerAspect > wallAspect) {
    h = outerH
    w = h * wallAspect
  } else {
    w = outerW
    h = w / wallAspect
  }
  const x = outerX + (outerW - w) / 2
  const y = outerY + (outerH - h) / 2
  return { x, y, width: w, height: h }
}
