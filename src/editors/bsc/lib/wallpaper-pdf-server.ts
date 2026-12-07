import sharp from 'sharp'
import { WALLPAPER_PRINT_DPI } from '@/editors/bsc/lib/wallpaper-transform'
import {
  BS_WALLPAPER_PDF_NOT_PROCESSABLE,
  logWallpaperTechnical,
} from '@/editors/bsc/lib/wallpaper-customer-messages-bs'

const PDF_MAGIC = Buffer.from('%PDF', 'ascii')

export function bufferLooksLikePdf(buf: Buffer): boolean {
  return buf.length >= 4 && buf.subarray(0, 4).equals(PDF_MAGIC)
}

/**
 * Production export / server preview: rasterize PDF page 0 via sharp/libvips.
 * On failure: logs technical cause; throws only {@link BS_WALLPAPER_PDF_NOT_PROCESSABLE} for clients.
 */
export async function ensureRasterImageBufferForWallpaperExport(buf: Buffer): Promise<Buffer> {
  if (!bufferLooksLikePdf(buf)) return buf
  try {
    return await sharp(buf, {
      page: 0,
      density: WALLPAPER_PRINT_DPI,
      limitInputPixels: false,
    })
      .png()
      .toBuffer()
  } catch (e) {
    logWallpaperTechnical('pdf-rasterize', e)
    throw new Error(BS_WALLPAPER_PDF_NOT_PROCESSABLE)
  }
}
