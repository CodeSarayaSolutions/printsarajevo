import { NextRequest, NextResponse } from 'next/server'
import sharp from 'sharp'
import { Readable } from 'stream'
import { ensureRasterImageBufferForWallpaperExport } from '@/editors/bsc/lib/wallpaper-pdf-server'
import { customerPreviewApiError } from '@/editors/bsc/lib/wallpaper-customer-messages-bs'

export const maxDuration = 120

const PREVIEW_MAX_DIM = 2048

/**
 * Generate a downscaled JPEG preview from a file already stored in Supabase Storage.
 * Used as a fallback when the browser can't decode a very large image client-side.
 *
 * Streams the file from storage directly into sharp to avoid buffering 200+ MB in memory.
 *
 * POST body: { bucket: string, path: string }
 * Returns: JPEG image (image/jpeg)
 */
export async function POST(request: NextRequest) {
  try {
    const { bucket, path } = (await request.json()) as {
      bucket?: string
      path?: string
    }

    if (bucket !== 'printsarajevo3d' || typeof path !== 'string' || !/^bsc\/graphics\/[a-zA-Z0-9_.-]+$/.test(path)) {
      return NextResponse.json(
        { success: false, error: 'Bucket i putanja su obavezni.' },
        { status: 400 }
      )
    }

    const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').replace(/\/+$/, '')
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!supabaseUrl || !serviceKey) {
      return NextResponse.json(
        { success: false, error: 'Pregled trenutno nije dostupan. Pokušajte ponovo kasnije.' },
        { status: 500 }
      )
    }

    const storageUrl = `${supabaseUrl}/storage/v1/object/authenticated/${bucket}/${path}`
    const storageRes = await fetch(storageUrl, {
      redirect: 'error', headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey },
    })

    if (!storageRes.ok) {
      console.error('Storage download failed:', storageRes.status, storageRes.statusText)
      return NextResponse.json(
        { success: false, error: 'Preuzimanje datoteke nije uspjelo. Pokušajte ponovo.' },
        { status: 500 }
      )
    }

    const isPdf = path.toLowerCase().endsWith('.pdf')

    if (isPdf) {
      const raw = Buffer.from(await storageRes.arrayBuffer())
      const raster = await ensureRasterImageBufferForWallpaperExport(raw)
      const meta = await sharp(raster, { limitInputPixels: false }).metadata()
      const pipeline = sharp(raster, { limitInputPixels: false, sequentialRead: false })
        .resize(PREVIEW_MAX_DIM, PREVIEW_MAX_DIM, {
          fit: 'inside',
          withoutEnlargement: true,
        })
        .jpeg({ quality: 80, mozjpeg: true })

      const { data: previewBuffer, info } = await pipeline.toBuffer({ resolveWithObject: true })

      const headers: Record<string, string> = {
        'Content-Type': 'image/jpeg',
        'X-Preview-Width': String(info.width),
        'X-Preview-Height': String(info.height),
        'Cache-Control': 'private, max-age=3600',
      }
      if (meta.width && meta.height) {
        headers['X-Source-Width'] = String(meta.width)
        headers['X-Source-Height'] = String(meta.height)
      }

      return new NextResponse(new Uint8Array(previewBuffer), {
        status: 200,
        headers,
      })
    }

    const webStream = storageRes.body
    if (!webStream) {
      return NextResponse.json(
        { success: false, error: 'Pregled trenutno nije dostupan. Pokušajte ponovo.' },
        { status: 500 }
      )
    }

    const nodeStream = Readable.fromWeb(webStream as import('stream/web').ReadableStream)

    const transform = sharp({ limitInputPixels: false, sequentialRead: true })
      .resize(PREVIEW_MAX_DIM, PREVIEW_MAX_DIM, {
        fit: 'inside',
        withoutEnlargement: true,
      })
      .jpeg({ quality: 80, mozjpeg: true })

    nodeStream.pipe(transform)

    const { data: previewBuffer, info } = await transform.toBuffer({ resolveWithObject: true })

    return new NextResponse(new Uint8Array(previewBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'image/jpeg',
        'X-Preview-Width': String(info.width),
        'X-Preview-Height': String(info.height),
        'Cache-Control': 'private, max-age=3600',
      },
    })
  } catch (e: unknown) {
    return NextResponse.json(customerPreviewApiError(e), { status: 500 })
  }
}
