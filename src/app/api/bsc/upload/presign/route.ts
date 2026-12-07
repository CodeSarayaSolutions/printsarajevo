import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseAdmin } from '@/editors/bsc/lib/supabase'

const BUCKET_3D = 'printsarajevo3d'
const BUCKET_2D = 'printsarajevo3d'

const MAX_2D_UPLOAD_MB = 5120
const MAX_3D_GRAPHICS_MB = 100

function mimeFromExt(ext: string | undefined): string {
  if (!ext) return 'application/octet-stream'
  const e = ext.toLowerCase()
  const map: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    webp: 'image/webp',
    svg: 'image/svg+xml',
    tiff: 'image/tiff',
    tif: 'image/tiff',
    pdf: 'application/pdf',
    gltf: 'model/gltf+json',
    glb: 'model/gltf-binary',
  }
  return map[e] ?? 'application/octet-stream'
}

/**
 * Returns a signed upload token so the browser can PUT the file directly to Supabase Storage,
 * avoiding huge bodies through Next.js (timeouts / 499 Client Closed Request).
 */
export const maxDuration = 60

export async function POST(request: NextRequest) {
  const supabase = createSupabaseAdmin()

  try {
    const body = await request.json()
    const {
      folder,
      productType: productTypeRaw,
      fileSize,
      originalName,
      maxSizeMB: maxSizeMBField,
    } = body as {
      folder?: string
      productType?: string
      fileSize?: unknown
      originalName?: string
      maxSizeMB?: number | string
    }

    const productType = productTypeRaw?.toLowerCase()

    if (!folder || !originalName || typeof fileSize !== 'number' || fileSize < 1) {
      return NextResponse.json(
        { success: false, error: 'Nedostaju folder, originalName ili fileSize.' },
        { status: 400 }
      )
    }

    const validFolders = ['graphics']
    if (!validFolders.includes(folder)) {
      return NextResponse.json({ success: false, error: 'Nepoznat folder.' }, { status: 400 })
    }

    const ext = originalName.split('.').pop()?.toLowerCase()
    const use2dBucket = productType === 'poster' || productType === 'wallpaper'
    const bucket = use2dBucket ? BUCKET_2D : BUCKET_3D

    const allowedImages = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'tiff', 'tif']
    const allowedModels = ['gltf', 'glb']
    const pdfWallpaperOk = productType === 'wallpaper' && ext === 'pdf'

    if (folder === 'models') {
      if (!ext || !allowedModels.includes(ext)) {
        return NextResponse.json(
          { success: false, error: 'Neispravna vrsta 3D datoteke.' },
          { status: 400 }
        )
      }
    } else {
      if (!ext || (!allowedImages.includes(ext) && !pdfWallpaperOk)) {
        return NextResponse.json(
          {
            success: false,
            error:
              productType === 'wallpaper'
                ? 'Neispravna vrsta datoteke. Dozvoljene su slike ili PDF (samo prva stranica).'
                : 'Neispravna vrsta slike.',
          },
          { status: 400 }
        )
      }
    }

    const defaultMaxSizeMB =
      folder === 'models'
        ? 50
        : use2dBucket
          ? Math.min(MAX_2D_UPLOAD_MB, 512)
          : 10

    let maxSizeMB = defaultMaxSizeMB
    const maxSizeOverride = Number(maxSizeMBField || '')
    if (Number.isFinite(maxSizeOverride) && maxSizeOverride > defaultMaxSizeMB) {
      const cap = use2dBucket ? MAX_2D_UPLOAD_MB : MAX_3D_GRAPHICS_MB
      maxSizeMB = Math.min(maxSizeOverride, cap)
    }

    if (fileSize > maxSizeMB * 1024 * 1024) {
      return NextResponse.json(
        { success: false, error: `Datoteka je prevelika (najviše ${maxSizeMB} MB).` },
        { status: 400 }
      )
    }

    const timestamp = Date.now()
    const sanitizedName = originalName
      .replace(/[^a-zA-Z0-9-_.]/g, '-')
      .replace(/\.[^.]+$/, '')
    const fileName = `${sanitizedName}-${timestamp}.${ext}`
    const path = `bsc/${folder}/${crypto.randomUUID()}-${fileName}`

    const { data, error } = await supabase.storage.from(bucket).createSignedUploadUrl(path)

    if (error || !data) {
      console.error('createSignedUploadUrl error:', error)
      return NextResponse.json(
        {
          success: false,
          error: error?.message ?? 'Priprema učitavanja nije uspjela. Pokušajte ponovo.',
        },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      bucket,
      path: data.path,
      token: data.token,
      signedUrl: data.signedUrl,
      publicUrl: `/api/bsc/file?path=${encodeURIComponent(path)}`,
      contentType: mimeFromExt(ext),
    })
  } catch (e: unknown) {
    console.error('presign exception:', e)
    return NextResponse.json(
      {
        success: false,
        error: 'Priprema učitavanja nije uspjela. Pokušajte ponovo.',
      },
      { status: 500 }
    )
  }
}
