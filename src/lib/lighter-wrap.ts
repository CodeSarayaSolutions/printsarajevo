type Panel = { uMin: number; uMax: number; vMin: number; vMax: number }

// Calibrated against the visible centerline of the narrow side.
// Keep the flat print file in editor coordinates and wrap it from this point
// when projecting onto the model's existing texture atlas.
export function drawLighterWrap(ctx: CanvasRenderingContext2D, panel: Panel, size: number, draw: () => void) {
  const left = panel.uMin * size
  const width = (panel.uMax - panel.uMin) * size
  const shift = (0.226 - panel.uMin) * size
  ctx.save()
  ctx.beginPath()
  ctx.rect(left, (1 - panel.vMax) * size, width, (panel.vMax - panel.vMin) * size)
  ctx.clip()
  ctx.translate(shift, 0)
  draw()
  ctx.translate(-width, 0)
  draw()
  ctx.restore()
}
