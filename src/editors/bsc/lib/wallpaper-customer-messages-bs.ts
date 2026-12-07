/**
 * Bosnian customer-facing copy + safe API error text for wallpaper/PDF flows.
 * Technical causes must be logged with {@link logWallpaperTechnical}, never sent raw to clients.
 */

/** PDF cannot be processed server-side (customer-safe; no Sharp/libvips/Poppler names). */
export const BS_WALLPAPER_PDF_NOT_PROCESSABLE =
  'Trenutno ne možemo obraditi ovaj PDF za pregled ili štampu. Molimo izvezite prvu stranicu kao kvalitetan PNG ili JPG i pokušajte ponovo.'

/** Generic preview API failure (non-specific). */
export const BS_WALLPAPER_PREVIEW_UNAVAILABLE =
  'Pregled se trenutno ne može napraviti. Pokušajte ponovo ili koristite drugu datoteku.'

/** Admin/CMS export failure (human, no stack traces). */
export const BS_WALLPAPER_EXPORT_FAILED =
  'Izvoz tapete nije uspio. Pokušajte ponovo ili kontaktirajte podršku.'

/** Matches {@link ensureRasterImageBufferForWallpaperExport} thrown Error.message. */
export function isWallpaperPdfCustomerMessage(message: string): boolean {
  return message === BS_WALLPAPER_PDF_NOT_PROCESSABLE
}

export function logWallpaperTechnical(scope: string, err: unknown): void {
  console.error(`[wallpaper:${scope}]`, err)
}

/**
 * Failed POST /api/bsc/upload/preview — always customer-safe Bosnian. Logs non-PDF failures.
 */
export function customerPreviewApiError(technical: unknown): { success: false; error: string } {
  const msg = technical instanceof Error ? technical.message : ''
  if (isWallpaperPdfCustomerMessage(msg)) {
    return { success: false, error: BS_WALLPAPER_PDF_NOT_PROCESSABLE }
  }
  logWallpaperTechnical('upload/preview', technical)
  return { success: false, error: BS_WALLPAPER_PREVIEW_UNAVAILABLE }
}

/**
 * Failed CMS wallpaper export — customer-safe; technical detail only in logs.
 */
export function customerExportWallpaperApiError(technical: unknown): { error: string } {
  const msg = technical instanceof Error ? technical.message : ''
  if (isWallpaperPdfCustomerMessage(msg)) {
    return { error: BS_WALLPAPER_PDF_NOT_PROCESSABLE }
  }
  logWallpaperTechnical('cms/export-wallpaper', technical)
  return { error: BS_WALLPAPER_EXPORT_FAILED }
}
