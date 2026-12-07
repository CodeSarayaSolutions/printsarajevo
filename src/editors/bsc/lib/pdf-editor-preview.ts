'use client'

/**
 * First-page PDF → editor preview (JPEG blob URL) using PDF.js.
 * Used for wallpaper uploads; grading uses dimensions at {@link WALLPAPER_PRINT_DPI}.
 */

import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import { WALLPAPER_PRINT_DPI } from '@/editors/bsc/lib/wallpaper-transform'

/** Keep in sync with `editorImagePreview.ts` (avoid circular import). */
const PREVIEW_MAX_DIM = 4096

export type PdfEditorPreviewResult = {
  previewUrl: string
  revoke: () => void
  sourceWidth: number
  sourceHeight: number
}

let workerConfigured = false

function ensurePdfWorker(): void {
  if (workerConfigured || typeof window === 'undefined') return
  GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString()
  workerConfigured = true
}

const MAX_SOURCE_PX = 50_000

export function isPdfLikeFile(file: File): boolean {
  if (file.type === 'application/pdf') return true
  const n = file.name?.toLowerCase() ?? ''
  return n.endsWith('.pdf')
}

/**
 * Renders PDF page 1 to a downscaled preview; sets source dimensions to the page
 * raster size at print DPI (same basis as wallpaper resolution checks).
 */
export async function buildPdfPreviewFromFile(file: File): Promise<PdfEditorPreviewResult> {
  ensurePdfWorker()

  const data = new Uint8Array(await file.arrayBuffer())
  const loadingTask = getDocument({ data, useSystemFonts: true })
  const pdf = await loadingTask.promise

  if (pdf.numPages < 1) {
    throw new Error('PDF nema stranica u datoteci.')
  }

  const page = await pdf.getPage(1)
  const printScale = WALLPAPER_PRINT_DPI / 72
  const vpPrint = page.getViewport({ scale: printScale })
  let sourceWidth = Math.round(vpPrint.width)
  let sourceHeight = Math.round(vpPrint.height)
  if (sourceWidth > MAX_SOURCE_PX || sourceHeight > MAX_SOURCE_PX) {
    const s = MAX_SOURCE_PX / Math.max(sourceWidth, sourceHeight)
    sourceWidth = Math.max(1, Math.round(sourceWidth * s))
    sourceHeight = Math.max(1, Math.round(sourceHeight * s))
  }

  const base = page.getViewport({ scale: 1 })
  const maxEdge = Math.max(base.width, base.height)
  const previewScale = Math.min(1, PREVIEW_MAX_DIM / maxEdge)
  const vp = page.getViewport({ scale: previewScale })

  const canvas = document.createElement('canvas')
  const w = Math.max(1, Math.floor(vp.width))
  const h = Math.max(1, Math.floor(vp.height))
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Platno nije dostupno u pregledniku.')

  const task = page.render({ canvas, viewport: vp })
  await task.promise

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
