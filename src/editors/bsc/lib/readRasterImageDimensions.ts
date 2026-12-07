/**
 * Read width/height from JPEG/PNG headers without decoding the full image.
 * Used to drive createImageBitmap({ resizeWidth, resizeHeight }) for huge wallpaper files.
 */

export async function readRasterImageDimensions(file: File): Promise<{
  width: number
  height: number
} | null> {
  const n = Math.min(file.size, 786_432) // 768KB — enough for JPEG markers + PNG IHDR
  const buf = await file.slice(0, n).arrayBuffer()
  const u8 = new Uint8Array(buf)

  // PNG: IHDR at offset 16
  if (u8.length >= 24 && u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47) {
    const dv = new DataView(buf)
    const w = dv.getUint32(16, false)
    const h = dv.getUint32(20, false)
    if (w > 0 && h > 0 && w < 1_000_000 && h < 1_000_000) return { width: w, height: h }
    return null
  }

  // JPEG: find SOF0 / SOF2 / SOF1 …
  if (u8.length >= 4 && u8[0] === 0xff && u8[1] === 0xd8) {
    let i = 2
    while (i < u8.length - 9) {
      if (u8[i] !== 0xff) {
        i++
        continue
      }
      const m = u8[i + 1]
      // Standalone markers (SOI, EOI, TEM, RST*)
      if (
        m === 0xd8 ||
        m === 0xd9 ||
        m === 0x01 ||
        (m >= 0xd0 && m <= 0xd7)
      ) {
        i += 2
        continue
      }
      const segLen = (u8[i + 2] << 8) | u8[i + 3]
      if (segLen < 2 || i + 2 + segLen > u8.length) break

      // Start of Frame markers carry dimensions
      if (
        (m >= 0xc0 && m <= 0xc3) ||
        (m >= 0xc5 && m <= 0xc7) ||
        (m >= 0xc9 && m <= 0xcb) ||
        (m >= 0xcd && m <= 0xcf)
      ) {
        const h = (u8[i + 5] << 8) | u8[i + 6]
        const w = (u8[i + 7] << 8) | u8[i + 8]
        if (w > 0 && h > 0 && w < 1_000_000 && h < 1_000_000) return { width: w, height: h }
        return null
      }

      i += 2 + segLen
    }
  }

  return null
}
