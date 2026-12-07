export function isSafari(): boolean {
  if (typeof navigator === 'undefined') return false
  return /^((?!chrome|android).)*safari/i.test(navigator.userAgent)
}

export function getDracoDecoderPath(): string {
  if (typeof window === 'undefined') return '/apparel/draco/'
  return `${window.location.origin}/apparel/draco/`
}
