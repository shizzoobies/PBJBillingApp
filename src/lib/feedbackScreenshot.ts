export type Tool = 'arrow' | 'circle' | 'blackout'
export type Point = { x: number; y: number }
export type Mark = { tool: Tool; start: Point; end: Point }
export type Shot = HTMLCanvasElement

export function maskPrivateFields(doc: Document) {
  const sensitive = [
    'input[type="password"]', '[autocomplete="one-time-code"]', '[autocomplete^="cc-"]',
    '#settings-group-security', '[data-feedback-private]', '.totp-qr', '[aria-label="Payment link"]',
  ]
  doc.querySelectorAll<HTMLElement>(sensitive.join(',')).forEach(element => {
    element.style.setProperty('visibility', 'hidden', 'important')
  })
  doc.querySelectorAll<HTMLInputElement>('input[readonly]').forEach(input => {
    if (/^https?:\/\//i.test(input.value)) input.value = ''
  })
  // The clone is a separate document. Prevent smooth scrolling from moving its viewport.
  doc.documentElement.style.scrollBehavior = 'auto'
}

export async function captureWorkspace(): Promise<Shot> {
  const { innerWidth: width, innerHeight: height, scrollX, scrollY } = window
  const { default: render } = await import('html2canvas-pro')
  return render(document.documentElement, {
    x: scrollX, y: scrollY, width, height, scrollX, scrollY,
    windowWidth: width, windowHeight: height,
    scale: Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(6_000_000 / (width * height))),
    logging: false, imageTimeout: 3000, allowTaint: false,
    ignoreElements: element => element.matches('[data-quick-feedback], iframe, video, object, embed'),
    onclone: maskPrivateFields,
  })
}

export async function readScreenshot(file: File): Promise<Shot> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error('Choose a PNG, JPG, or WebP up to 10 MB.')
  }
  const bitmap = await createImageBitmap(file)
  try {
    const scale = Math.min(1, Math.sqrt(6_000_000 / (bitmap.width * bitmap.height)))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Cannot draw image')
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return canvas
  } finally {
    bitmap.close()
  }
}

export function paintScreenshot(canvas: Shot, original: Shot, marks: Mark[]) {
  canvas.width = original.width
  canvas.height = original.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Unable to draw screenshot')
  ctx.drawImage(original, 0, 0)
  const stroke = Math.max(3, Math.min(canvas.width, canvas.height) / 155)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const { tool, start, end } of marks) {
    if (tool === 'blackout') continue
    const dx = end.x - start.x
    const dy = end.y - start.y
    ctx.beginPath()
    if (tool === 'circle') {
      ctx.ellipse(start.x + dx / 2, start.y + dy / 2, Math.abs(dx / 2), Math.abs(dy / 2), 0, 0, 2 * Math.PI)
    } else {
      const angle = Math.atan2(dy, dx)
      const length = Math.min(stroke * 5, Math.hypot(dx, dy) / 2)
      ctx.moveTo(start.x, start.y)
      ctx.lineTo(end.x, end.y)
      for (const offset of [-0.52, 0.52]) {
        ctx.moveTo(end.x, end.y)
        ctx.lineTo(end.x - length * Math.cos(angle + offset), end.y - length * Math.sin(angle + offset))
      }
    }
    ctx.lineWidth = stroke + 3
    ctx.strokeStyle = '#fff'
    ctx.stroke()
    ctx.lineWidth = stroke
    ctx.strokeStyle = '#d10c47'
    ctx.stroke()
  }
  // Snap outwards to whole pixels. No antialiased or partially transparent edges.
  ctx.fillStyle = '#000'
  for (const { tool, start, end } of marks) {
    if (tool !== 'blackout') continue
    const x = Math.floor(Math.min(start.x, end.x))
    const y = Math.floor(Math.min(start.y, end.y))
    ctx.fillRect(x, y, Math.ceil(Math.max(start.x, end.x)) - x, Math.ceil(Math.max(start.y, end.y)) - y)
  }
}

export async function flattenScreenshot(original: Shot, marks: Mark[]) {
  const canvas = document.createElement('canvas')
  paintScreenshot(canvas, original, marks)
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob || blob.size > 10 * 1024 * 1024) throw new Error('Choose a smaller image or remove the screenshot.')
  return new File([blob], 'quick-feedback.png', { type: 'image/png' })
}
