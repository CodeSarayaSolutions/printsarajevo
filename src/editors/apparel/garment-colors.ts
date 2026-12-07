export const GARMENT_PRODUCT_COLORS = [
  { name: 'Bijela', value: '#ffffff' },
  { name: 'Crna', value: '#1a1a1a' },
  { name: 'Crvena', value: '#ef4444' },
  { name: 'Plava', value: '#3b82f6' },
  { name: 'Zelena', value: '#10b981' },
  { name: 'Žuta', value: '#f59e0b' },
] as const;

const DARK_GARMENT_HEX = new Set([
  '#000000',
  '#0a0a0a',
  '#1a1a1a',
  'black',
]);

export function isDarkGarmentColor(color: string | undefined): boolean {
  if (!color) return false;
  return DARK_GARMENT_HEX.has(color.toLowerCase());
}

/** Softer albedo for the 3D preview — fabric is never a flat #000/#fff swatch. */
export function toPreviewGarmentColor(color: string): string {
  const normalized = color.toLowerCase();
  if (normalized === '#ffffff') return '#f2f2f0';
  if (normalized === '#000000') return '#1a1a1a';
  return color;
}

export function garmentColorName(color: string | undefined): string {
  if (!color) return '';
  const normalized = color.toLowerCase();
  const match = GARMENT_PRODUCT_COLORS.find((entry) => entry.value === normalized);
  if (match) return match.name;

  const legacyNames: Record<string, string> = {
    '#000000': 'Crna',
    '#eab308': 'Žuta',
  };
  return legacyNames[normalized] || color;
}
