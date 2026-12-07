/** Softer albedo for the 3D preview — fabric is never a flat #000/#fff swatch. */
export function toPreviewGarmentColor(color: string): string {
  const normalized = color.toLowerCase()
  if (normalized === '#ffffff') return '#f2f2f0'
  if (normalized === '#000000') return '#1a1a1a'
  return color
}
