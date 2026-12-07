// World-space lengths of one U and one V unit on the mug's outer printable wall,
// measured from its triangle positions and UVs after applying the model transform.
const mugSurfaceAspect = 156.71418 / 40.30967

export function surfaceAspect(model: string) {
  return /\/cup(?:\.glb|\/scene\.gltf)$/.test(model) ? mugSurfaceAspect : 1
}

// The outer wall unwraps at the handle. Leave about 25 degrees clear on each side.
export function horizontalPrintBounds(model: string, left: number, width: number,
  position: number, artworkWidth: number) {
  if (surfaceAspect(model) === 1) return { left, width, center: left + position * width }
  const inset = width * 0.07
  const safeWidth = width - 2 * inset
  const travel = Math.max(0, safeWidth - artworkWidth)
  return { left: left + inset, width: safeWidth, center: left + width / 2 + (position - 0.5) * travel }
}

export function drawPrintZone(ctx: CanvasRenderingContext2D, atlas: HTMLCanvasElement,
  x: number, y: number, width: number, height: number, model: string) {
  const aspect = surfaceAspect(model)
  let outputWidth = ctx.canvas.width
  let outputHeight = ctx.canvas.height
  if (aspect !== 1) {
    const zoneRatio = width * aspect / height
    outputWidth = Math.min(outputWidth, outputHeight * zoneRatio)
    outputHeight = outputWidth / zoneRatio
  }
  ctx.save()
  if (model.includes('/badge')) {
    ctx.beginPath()
    ctx.arc(outputWidth / 2, outputHeight / 2, Math.min(outputWidth, outputHeight) / 2, 0, 2 * Math.PI)
    ctx.clip()
  }
  ctx.drawImage(atlas, x, y, width, height, (ctx.canvas.width - outputWidth) / 2,
    (ctx.canvas.height - outputHeight) / 2, outputWidth, outputHeight)
  ctx.restore()
}

// Reserve a small base-colour border so clamped UVs outside the printable panel
// sample porcelain even when artwork reaches the edge.
export function previewWindow(area?: { uMin: number; uMax: number; vMin: number; vMax: number }) {
  if (!area) return { x: 1, y: 1, offsetX: 0, offsetY: 0 }
  const border = 0.01
  const x = 1 / (area.uMax - area.uMin + 2 * border)
  const y = 1 / (area.vMax - area.vMin + 2 * border)
  return { x, y, offsetX: (border - area.uMin) * x, offsetY: (area.vMax - 1 + border) * y }
}

// A full turn of the outer wall spans 0.25 U in both mug models. In the
// front view a chord looks shorter than its corresponding arc. Compensate
// by the artwork's horizontal span, including rotation. Wide wraps still
// travel around the sides, where a single view cannot show the whole image.
export function mugFrontViewScale(widthInU: number) {
  const halfSpan = Math.min(Math.PI * widthInU / 0.25, 0.8)
  return halfSpan > 0 ? Math.asin(halfSpan) / halfSpan : 1
}
