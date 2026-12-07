import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseAdmin } from '@/editors/bsc/lib/supabase'

const BUCKET_3D = 'printsarajevo3d'
const BUCKET_2D = 'printsarajevo3d'

/** Max upload size cap (MB) for poster/wallpaper — print files are often hundreds of MB. */
const MAX_2D_UPLOAD_MB = 2048
/** Cap for 3D editor uploads (graphics, models). */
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
  }
  return map[e] ?? 'application/octet-stream'
}

/** Long-running uploads for large print files (raise on self-host if needed). */
export const maxDuration = 900

export async function POST(request: NextRequest) {
  const supabase = createSupabaseAdmin()

  try {
    const formData = await request.formData()
    const file = formData.get('file') as File | null
    const folder = formData.get('folder') as string | null
    const maxSizeOverride = Number(formData.get('maxSizeMB') || '')
    const productType = (formData.get('productType') as string)?.toLowerCase()

    if (!file) {
      return NextResponse.json(
        { success: false, error: 'Nije odabrana datoteka.' },
        { status: 400 }
      )
    }

    if (!folder) {
      return NextResponse.json(
        { success: false, error: 'Nije odabran folder.' },
        { status: 400 }
      )
    }

    const validFolders = ['graphics']
    if (!validFolders.includes(folder)) {
      return NextResponse.json(
        { success: false, error: 'Nepoznat folder.' },
        { status: 400 }
      )
    }

    const ext = file.name.split('.').pop()?.toLowerCase()
    const use2dBucket = productType === 'poster' || productType === 'wallpaper'
    /** 3dmodel = shirt/3D editor (GLB, preview PNGs, CMS assets). 2dmodel = poster & tapete — full-res print files. */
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
    if (Number.isFinite(maxSizeOverride) && maxSizeOverride > defaultMaxSizeMB) {
      const cap = use2dBucket ? MAX_2D_UPLOAD_MB : MAX_3D_GRAPHICS_MB
      maxSizeMB = Math.min(maxSizeOverride, cap)
    }

    if (file.size > maxSizeMB * 1024 * 1024) {
      return NextResponse.json(
        { success: false, error: `Datoteka je prevelika (najviše ${maxSizeMB} MB).` },
        { status: 400 }
      )
    }

    const arrayBuffer = await file.arrayBuffer()
    const buffer = Buffer.from(arrayBuffer)

    let contentType = file.type?.trim() || mimeFromExt(ext)
    const outputExt = ext ?? 'bin'

    const timestamp = Date.now()
    const sanitizedName = file.name
      .replace(/[^a-zA-Z0-9-_.]/g, '-')
      .replace(/\.[^.]+$/, '')
    const fileName = `${sanitizedName}-${timestamp}.${outputExt}`
    const path = `bsc/${folder}/${crypto.randomUUID()}-${fileName}`

    const { data, error } = await supabase.storage
      .from(bucket)
      .upload(path, buffer, {
        contentType,
        cacheControl: '3600',
        upsert: false,
      })

    if (error) {
      console.error('Upload error:', error)
      return NextResponse.json(
        { success: false, error: 'Učitavanje nije uspjelo. Pokušajte ponovo.' },
        { status: 500 }
      )
    }



    return NextResponse.json({
      success: true,
      url: `/api/bsc/file?path=${encodeURIComponent(path)}`,
      path: data.path,
      fileName: fileName,
    })
  } catch (error: unknown) {
    console.error('Upload exception:', error)
    return NextResponse.json(
      { success: false, error: 'Učitavanje nije uspjelo. Pokušajte ponovo.' },
      { status: 500 }
    )
  }
}

