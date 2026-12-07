// Remove 'pen' to show it in both product pickers again.
const hiddenProductSlugs = new Set(['pen'])

export function isProductListed(slug: string) {
  return !hiddenProductSlugs.has(slug)
}
