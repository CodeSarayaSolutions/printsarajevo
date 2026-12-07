/**
 * Downscale images for the 2D editor (Konva) while full-resolution files stay in storage.
 * Uses header dimensions + decode-time resize when possible so huge wallpaper JPEG/PNG can preview.
 *
 * Fallback chain (each tried only when the previous fails):
 *  1) createImageBitmap(file, { resizeWidth, resizeHeight })  — fastest, decode-time resize
 *  2) createImageBitmap(file) + canvas down-scale             — full decode in one shot
 *  3) <img> element + canvas draw                             — browser native decoder, often
 *                                                                handles larger files than (1)/(2)
 *  4) Give up client-side → return null so caller can fall back to server-side preview
 */

import type { CanvasElement } from '@/editors/bsc/components/2d/PosterCanvas'
import { readRasterImageDimensions } from '@/editors/bsc/lib/readRasterImageDimensions'
import { BS_WALLPAPER_PREVIEW_UNAVAILABLE } from '@/editors/bsc/lib/wallpaper-customer-messages-bs'

export const EDITOR_PREVIEW_MAX_DIM = 4096

function looksLikePdfFile(file: File): boolean {
  if (file.type === 'application/pdf') return true
  return (file.name?.toLowerCase() ?? '').endsWith('.pdf')
}

export type EditorPreviewResult = {
  previewUrl: string
  revoke: () => void
  sourceWidth: number
  sourceHeight: number
}

async function scaleBitmapToMaxDim(bmp: ImageBitmap): Promise<ImageBitmap> {
  const maxDim = Math.max(bmp.width, bmp.height)
  if (maxDim <= EDITOR_PREVIEW_MAX_DIM) return bmp
  const scale = EDITOR_PREVIEW_MAX_DIM / maxDim
  const dw = Math.max(1, Math.round(bmp.width * scale))
  const dh = Math.max(1, Math.round(bmp.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = dw
  canvas.height = dh
  const ctx = canvas.getContext('2d')
    if (!ctx) {
    bmp.close()
    throw new Error('Platno nije dostupno u pregledniku.')
  }
  ctx.drawImage(bmp, 0, 0, dw, dh)
  bmp.close()
  return createImageBitmap(canvas)
}

/**
 * Fallback decoder: load via <img> element (uses the browser's native image codec which
 * can handle substantially larger files than createImageBitmap on many platforms) then
 * draw directly to a down-scaled canvas.
 */
async function decodeViaImgElement(
  file: File,
  targetW: number,
  targetH: number
): Promise<ImageBitmap> {
  const objectUrl = URL.createObjectURL(file)
  try {
    const img = new Image()
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('Image element decode failed'))
      img.src = objectUrl
    })
    // img.decode() ensures pixels are ready before we draw
    if (typeof img.decode === 'function') {
      await img.decode()
    }
    const canvas = document.createElement('canvas')
    canvas.width = targetW
    canvas.height = targetH
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Platno nije dostupno u pregledniku.')
    ctx.drawImage(img, 0, 0, targetW, targetH)
    return createImageBitmap(canvas)
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

export async function buildEditorPreviewFromFile(file: File): Promise<EditorPreviewResult> {
  if (looksLikePdfFile(file)) {
    const { buildPdfPreviewFromFile } = await import('@/editors/bsc/lib/pdf-editor-preview')
    return buildPdfPreviewFromFile(file)
  }

  const parsed = await readRasterImageDimensions(file)

  let sourceWidth: number
  let sourceHeight: number
  let previewBmp: ImageBitmap

  if (parsed) {
    sourceWidth = parsed.width
    sourceHeight = parsed.height
    const maxDim = Math.max(sourceWidth, sourceHeight)
    const scale = maxDim <= EDITOR_PREVIEW_MAX_DIM ? 1 : EDITOR_PREVIEW_MAX_DIM / maxDim
    const dw = Math.max(1, Math.round(sourceWidth * scale))
    const dh = Math.max(1, Math.round(sourceHeight * scale))

    try {
      previewBmp = await createImageBitmap(file, {
        resizeWidth: dw,
        resizeHeight: dh,
        resizeQuality: 'high',
      })
    } catch (e) {
      console.warn('createImageBitmap (resize) failed, fallback:', e)
      try {
        const raw = await createImageBitmap(file)
        previewBmp = await scaleBitmapToMaxDim(raw)
      } catch (e2) {
        console.warn('createImageBitmap fallback failed, trying <img> element:', e2)
        try {
          previewBmp = await decodeViaImgElement(file, dw, dh)
        } catch (e3) {
          console.warn('<img> element fallback also failed:', e3)
          throw new Error(
            'Pregled se ne može napraviti (prevelika rezolucija ili nepodržan format). Pokušajte PNG ili JPEG, ili manju širinu i visinu u pikselima.'
          )
        }
      }
    }
  } else {
    // No header dimensions available — try decoding blindly
    let bmp: ImageBitmap | null = null
    try {
      bmp = await createImageBitmap(file)
    } catch (e) {
      console.warn('createImageBitmap failed, trying <img> element:', e)
    }

    if (bmp) {
      sourceWidth = bmp.width
      sourceHeight = bmp.height
      previewBmp = await scaleBitmapToMaxDim(bmp)
    } else {
      // <img> element fallback — we don't know dimensions yet
      const objectUrl = URL.createObjectURL(file)
      try {
        const img = new Image()
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve()
          img.onerror = () => reject(new Error('Image element decode failed'))
          img.src = objectUrl
        })
        if (typeof img.decode === 'function') {
          await img.decode()
        }
        sourceWidth = img.naturalWidth
        sourceHeight = img.naturalHeight
        const maxDim = Math.max(sourceWidth, sourceHeight)
        const s = maxDim <= EDITOR_PREVIEW_MAX_DIM ? 1 : EDITOR_PREVIEW_MAX_DIM / maxDim
        const dw = Math.max(1, Math.round(sourceWidth * s))
        const dh = Math.max(1, Math.round(sourceHeight * s))
        const canvas = document.createElement('canvas')
        canvas.width = dw
        canvas.height = dh
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new Error('Platno nije dostupno u pregledniku.')
        ctx.drawImage(img, 0, 0, dw, dh)
        previewBmp = await createImageBitmap(canvas)
      } catch (e2) {
        console.warn('<img> element fallback failed:', e2)
        throw new Error(
          'Pregled se ne može napraviti (neuspjelo učitavanje). Za TIFF ili vrlo velike datoteke pokušajte PNG ili JPEG.'
        )
      } finally {
        URL.revokeObjectURL(objectUrl)
      }
    }
  }

  const canvas = document.createElement('canvas')
  canvas.width = previewBmp.width
  canvas.height = previewBmp.height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    previewBmp.close()
    throw new Error('Platno nije dostupno u pregledniku.')
  }
  ctx.drawImage(previewBmp, 0, 0)
  previewBmp.close()

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('toBlob failed'))),
      'image/jpeg',
      0.92
    )
  })
  const previewUrl = URL.createObjectURL(blob)
  return {
    previewUrl,
    revoke: () => URL.revokeObjectURL(previewUrl),
    sourceWidth,
    sourceHeight,
  }
}

/** Downloads full file then builds preview — used when loading a saved design by URL. */
export async function buildEditorPreviewFromUrl(url: string): Promise<EditorPreviewResult> {
  const res = await fetch(url, { mode: 'cors' })
  if (!res.ok) {
    throw new Error(`Učitavanje datoteke nije uspjelo (${res.status}).`)
  }
  const blob = await res.blob()
  const pathLower = url.split('?')[0]?.toLowerCase() ?? ''
  const looksPdf =
    blob.type === 'application/pdf' || pathLower.endsWith('.pdf')
  if (looksPdf) {
    const { buildPdfPreviewFromFile } = await import('@/editors/bsc/lib/pdf-editor-preview')
    return buildPdfPreviewFromFile(
      new File([blob], 'source.pdf', { type: blob.type || 'application/pdf' })
    )
  }
  const type = blob.type && blob.type.startsWith('image/') ? blob.type : 'image/jpeg'
  return buildEditorPreviewFromFile(new File([blob], 'preview-source', { type }))
}

/** Persist only canonical storage URLs — never blob: preview URLs in saved JSON. */
export function persistElementsForDesign(elements: CanvasElement[]): CanvasElement[] {
  return elements.map((e) => {
    if (e.type !== 'image') return e
    const full = e.fullImageUrl
    if (!full) return e
    return { ...e, src: full, fullImageUrl: full }
  })
}

/**
 * Server-side preview via Supabase Storage image transforms.
 *
 * Supabase's /render/image endpoint automatically downscales images on the CDN
 * side — no need to download 200+ MB files to our server. Falls back to our
 * sharp-based API endpoint if the transform request fails.
 *
 * The sourceWidth/sourceHeight come from the header dimensions the caller already
 * knows (from readRasterImageDimensions). If not provided, we return 1×1 as
 * fallback (the caller should have them already).
 */
export async function buildServerSidePreview(
  bucket: string,
  path: string,
  knownSourceWidth?: number,
  knownSourceHeight?: number,
): Promise<EditorPreviewResult> {
  let blob: Blob
  let sourceWidth = knownSourceWidth || 0
  let sourceHeight = knownSourceHeight || 0
  // Fallback: our sharp-based preview API
  {
    const res = await fetch('/api/bsc/upload/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bucket, path }),
    })
    if (!res.ok) {
      let msg = BS_WALLPAPER_PREVIEW_UNAVAILABLE
      try {
        const j = (await res.json()) as { error?: string }
        if (j.error && typeof j.error === 'string') msg = j.error
      } catch {
        /* ignore */
      }
      throw new Error(msg)
    }
    sourceWidth = sourceWidth || parseInt(res.headers.get('X-Source-Width') || '0', 10)
    sourceHeight = sourceHeight || parseInt(res.headers.get('X-Source-Height') || '0', 10)
    blob = await res.blob()
  }

  const previewUrl = URL.createObjectURL(blob)
  return {
    previewUrl,
    revoke: () => URL.revokeObjectURL(previewUrl),
    sourceWidth: sourceWidth || 1,
    sourceHeight: sourceHeight || 1,
  }
}
