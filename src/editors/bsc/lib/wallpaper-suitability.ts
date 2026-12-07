/**
 * Wallpaper suitability grading — human-friendly tiers built on top of
 * {@link wallpaperResolutionRatio} (unchanged pixel math).
 *
 * Production context: wallpaper is viewed from room distance; mural vs repeat
 * have different perceptual forgiveness; PDF/SVG are still rasterized at export.
 */

import {
  WALLPAPER_PRINT_DPI,
  wallpaperResolutionRatio,
} from '@/editors/bsc/lib/wallpaper-transform'

export type WallpaperAssetKind = 'raster' | 'svg' | 'pdf' | 'unknown'

export type WallpaperSuitabilityGrade =
  | 'excellent'
  | 'very_good'
  | 'good'
  | 'borderline'
  | 'too_weak'

export type WallpaperSuitabilityMode = 'mural' | 'repeat'

export type WallpaperSuitabilityInput = {
  wallWidthCm: number
  wallHeightCm: number
  sourceWidth: number
  sourceHeight: number
  mode: WallpaperSuitabilityMode
  /** From File.type when available */
  sourceMime?: string
  /** Original filename — used to infer PDF/SVG when MIME is missing */
  sourceFileNameHint?: string
  printDpi?: number
}

export type WallpaperSuitabilityResult = {
  grade: WallpaperSuitabilityGrade
  /** 0–100 comfort score (higher = better expected result at distance) */
  score: number
  /** Unadjusted min(src/reqW, src/reqH) — same as legacy `ratio` */
  resolutionRatio: number
  /** Used only for grading bands — includes soft boosts (viewing distance, mode, asset kind) */
  effectiveRatio: number
  req: { width: number; height: number }
  metrics: {
    wallAreaCm2: number
    limitingPpiEquivalent: number
    assetKind: WallpaperAssetKind
    viewingDistanceBoost: number
    repeatComfortBoost: number
    vectorRasterBoost: number
  }
  ui: {
    headline: string
    body?: string
    tips: string[]
    technicalLine: string
  }
  flags: {
    showQualityOverlay: boolean
    overlaySeverity: 'borderline' | 'weak' | null
    blocksCheckout: boolean
    warnAtCheckout: boolean
  }
}

/**
 * Viewing-distance calibration: raw ratio uses print DPI vs full wall — that bar is
 * intentionally harsh. This boost maps “will it look fine from the sofa?” without
 * pretending there are more pixels (see technical line for real ratios).
 */
const VIEWING_DISTANCE_BOOST = 0.45

/** Repeat: motif repeats — slightly more forgiving than one stretched mural (not for tiny junk). */
const REPEAT_COMFORT_BOOST = 0.08

/** Only apply repeat boost when the file isn’t essentially a postage stamp vs the wall */
const REPEAT_BOOST_MIN_RAW_RATIO = 0.056

/** PDF/SVG: may scale more cleanly in design; export still rasterizes — keep modest */
const VECTOR_OR_PDF_BOOST = 0.045

const EFFECTIVE_RATIO_CAP = 1.48

export function inferWallpaperAssetKind(
  mime?: string,
  fileNameHint?: string
): WallpaperAssetKind {
  const m = (mime || '').toLowerCase()
  const ext = fileNameHint?.split('.').pop()?.toLowerCase() || ''
  if (m === 'application/pdf' || ext === 'pdf') return 'pdf'
  if (m === 'image/svg+xml' || ext === 'svg') return 'svg'
  if (m.startsWith('image/')) return 'raster'
  return 'unknown'
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n))
}

/**
 * Effective-ratio bands (after viewing + mode boosts). Tuned so typical phone photos
 * on normal walls land in good/borderline, premium / large files can reach very_good+,
 * and tiny web images stay weak.
 */
function gradeFromEffectiveRatio(r: number): WallpaperSuitabilityGrade {
  if (r >= 0.9) return 'excellent'
  if (r >= 0.68) return 'very_good'
  if (r >= 0.54) return 'good'
  if (r >= 0.465) return 'borderline'
  return 'too_weak'
}

function scoreFromEffectiveRatio(r: number): number {
  const x = clamp(r, 0.35, 1.45)
  // Smooth curve: weak → excellent (calibrated to new effective bands)
  return Math.round(clamp(15 + 85 * ((x - 0.35) / 1.05) ** 0.82, 0, 100))
}

const GRADE_UI: Record<
  WallpaperSuitabilityGrade,
  { headline: string; body?: string }
> = {
  excellent: {
    headline: 'Ova slika će izgledati odlično na vašem zidu.',
    body: 'Detalji će biti čisti i mirni s uobičajene udaljenosti u sobi — jak rezultat za tapetu.',
  },
  very_good: {
    headline: 'Ova slika će izgledati vrlo dobro na vašem zidu.',
    body: 'Očekujte jak, ugodan dojam pri uobičajenom gledanju iz sobe — dobar izbor za ovu veličinu.',
  },
  good: {
    headline: 'Ova slika će izgledati dobro na vašem zidu.',
    body: 'Očekujte ugodan dojam pri gledanju tapete iz sobe — dobar rezultat za ovu veličinu zida.',
  },
  borderline: {
    headline: 'Ova slika može izgledati malo mekše izbliza.',
    body: 'S udaljenosti tapeta često je i dalje sasvim uobičajen dojam; izbliza pojedini detalji mogu biti mekši nego kod jače datoteke.',
  },
  too_weak: {
    headline: 'Ova slika je preslaba za ovu veličinu zida.',
    body: 'Za ovako veliku površinu preporučujemo jači izvor slike ili manju veličinu zida kako bi štampa bila dovoljno oštra.',
  },
}

const EDU_TIPS_ALWAYS = [
  'Veći zidovi koriste više piksela nego mali prikaz na ekranu — procjenu radimo za vaše stvarne dimenzije u cm.',
  'Tapeta se u sobi gleda s veće udaljenosti nego fotografija u ruci — to je uobičajeno za ovu vrstu proizvoda.',
  'Čist motiv i dobro osvjetljenje često daju jak dojam i kad datoteka nije najveća u pikselima.',
]

const EDU_TIPS_VECTOR = [
  'PDF i SVG se u pripremi za štampu pretvaraju u sliku od piksela — kvalitet i dalje ovisi o postavkama izvoza.',
]

function buildTechnicalLineFixed(input: {
  req: { width: number; height: number }
  srcW: number
  srcH: number
  resolutionRatio: number
  effectiveRatio: number
  limitingPpiEquivalent: number
  dpi: number
  mode: WallpaperSuitabilityMode
  assetKind: WallpaperAssetKind
}): string {
  const kind =
    input.assetKind === 'pdf'
      ? 'PDF (za štampu se pretvara u sliku od piksela)'
      : input.assetKind === 'svg'
        ? 'SVG (za štampu se pretvara u sliku od piksela)'
        : input.assetKind === 'raster'
          ? 'rasterska slika'
          : 'tip datoteke nije pouzdan'
  return (
    `Puna površina zida @ ${input.dpi} DPI ≈ ${input.req.width}×${input.req.height} px · ` +
    `datoteka ${input.srcW}×${input.srcH} px · odnos pokrivenosti ${(input.resolutionRatio * 100).toFixed(0)} % · ` +
    `ograničavajuća os ≈ ${Math.round(input.limitingPpiEquivalent)} PPI · način: ${input.mode === 'repeat' ? 'ponavljanje' : 'mural'} · ${kind} · ` +
    `efektivni odnos za ocjenu ≈ ${(input.effectiveRatio * 100).toFixed(0)} % (udaljenost gledanja + način + tip).`
  )
}

/**
 * Full suitability assessment for the wallpaper editor / checkout.
 */
export function computeWallpaperSuitability(
  input: WallpaperSuitabilityInput
): WallpaperSuitabilityResult {
  const dpi = input.printDpi ?? WALLPAPER_PRINT_DPI
  const { ratio: resolutionRatio, req } = wallpaperResolutionRatio(
    input.sourceWidth,
    input.sourceHeight,
    input.wallWidthCm,
    input.wallHeightCm,
    dpi
  )

  const wallAreaCm2 = Math.max(0, input.wallWidthCm * input.wallHeightCm)
  const limitingPpiEquivalent = resolutionRatio * dpi

  const assetKind = inferWallpaperAssetKind(input.sourceMime, input.sourceFileNameHint)

  let vectorRasterBoost = 0
  if (assetKind === 'svg' || assetKind === 'pdf') {
    vectorRasterBoost = VECTOR_OR_PDF_BOOST
  }

  const repeatComfortBoost =
    input.mode === 'repeat' && resolutionRatio >= REPEAT_BOOST_MIN_RAW_RATIO
      ? REPEAT_COMFORT_BOOST
      : 0
  const viewingDistanceBoost = VIEWING_DISTANCE_BOOST

  let effectiveRatio =
    resolutionRatio + viewingDistanceBoost + repeatComfortBoost + vectorRasterBoost
  effectiveRatio = Math.min(EFFECTIVE_RATIO_CAP, effectiveRatio)

  const grade = gradeFromEffectiveRatio(effectiveRatio)
  const score = scoreFromEffectiveRatio(effectiveRatio)

  const g = GRADE_UI[grade]
  const tips = [...EDU_TIPS_ALWAYS]
  if (assetKind === 'svg' || assetKind === 'pdf') {
    tips.splice(1, 0, ...EDU_TIPS_VECTOR)
  }

  const technicalLine = buildTechnicalLineFixed({
    req,
    srcW: input.sourceWidth,
    srcH: input.sourceHeight,
    resolutionRatio,
    effectiveRatio,
    limitingPpiEquivalent,
    dpi,
    mode: input.mode,
    assetKind,
  })

  const showQualityOverlay = grade === 'borderline' || grade === 'too_weak'
  const overlaySeverity: 'borderline' | 'weak' | null = !showQualityOverlay
    ? null
    : grade === 'borderline'
      ? 'borderline'
      : 'weak'

  const blocksCheckout =
    grade === 'too_weak' ||
    /** Absolute junk vs wall (e.g. tiny banner on huge wall) — independent of soft boosts */
    resolutionRatio < 0.038

  /** Soft toast only for the ambiguous band — “good” after boosts is intentional, not a warning */
  const warnAtCheckout = !blocksCheckout && grade === 'borderline'

  return {
    grade,
    score,
    resolutionRatio,
    effectiveRatio,
    req,
    metrics: {
      wallAreaCm2,
      limitingPpiEquivalent,
      assetKind,
      viewingDistanceBoost,
      repeatComfortBoost,
      vectorRasterBoost,
    },
    ui: {
      headline: g.headline,
      body: g.body,
      tips,
      technicalLine,
    },
    flags: {
      showQualityOverlay,
      overlaySeverity,
      blocksCheckout,
      warnAtCheckout,
    },
  }
}

/** Checkout / cart: only image dimensions + wall + mode — no MIME */
export function computeWallpaperSuitabilityMinimal(args: {
  imageWidth: number
  imageHeight: number
  wallWidthCm: number
  wallHeightCm: number
  mode?: WallpaperSuitabilityMode
  printDpi?: number
}): WallpaperSuitabilityResult {
  return computeWallpaperSuitability({
    wallWidthCm: args.wallWidthCm,
    wallHeightCm: args.wallHeightCm,
    sourceWidth: args.imageWidth,
    sourceHeight: args.imageHeight,
    mode: args.mode ?? 'mural',
    printDpi: args.printDpi,
  })
}
