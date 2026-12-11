/**
 * Screenshot sources: an in-page DOM snapshot (no permission prompt), the browser screen-capture
 * API as fallback, file upload and clipboard paste.
 */

const MAX_IMAGE_BYTES = 8 * 1024 * 1024

export type ScreenshotErrorCode = 'capture_failed' | 'not_image' | 'too_large' | 'read_failed'

/** Typed failure; the UI maps `code` to localized copy. */
export class ScreenshotError extends Error {
  readonly code: ScreenshotErrorCode

  constructor(code: ScreenshotErrorCode, message: string) {
    super(message)
    this.name = 'ScreenshotError'
    this.code = code
  }
}

function copyComputedStyles(source: Element, target: Element): void {
  const computed = window.getComputedStyle(source)
  const targetStyle = (target as HTMLElement).style
  for (const property of Array.from(computed)) {
    targetStyle.setProperty(property, computed.getPropertyValue(property), computed.getPropertyPriority(property))
  }

  if (target instanceof HTMLImageElement && source instanceof HTMLImageElement) {
    target.src = source.currentSrc || source.src
  }
  if (target instanceof HTMLCanvasElement && source instanceof HTMLCanvasElement) {
    const context = target.getContext('2d')
    if (context) {
      target.width = source.width
      target.height = source.height
      context.drawImage(source, 0, 0)
    }
  }
  if (target instanceof HTMLTextAreaElement && source instanceof HTMLTextAreaElement) {
    target.value = source.value
    target.textContent = source.value
  }
  if (target instanceof HTMLInputElement && source instanceof HTMLInputElement) {
    target.value = source.value
    target.setAttribute('value', source.value)
    if (source.checked) target.setAttribute('checked', 'checked')
  }

  const targetChildren = Array.from(target.children)
  Array.from(source.children).forEach((child, index) => {
    const targetChild = targetChildren[index]
    if (targetChild) copyComputedStyles(child, targetChild)
  })
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.decoding = 'async'
    image.onload = () => resolve(image)
    image.onerror = () => reject(new ScreenshotError('capture_failed', 'Failed to render app capture.'))
    image.src = url
  })
}

/** Snapshot of `rootElementId` (default: the body) rendered through an SVG foreignObject. */
export async function captureAppView(rootElementId?: string): Promise<string> {
  const root = rootElementId ? document.getElementById(rootElementId) : document.body
  if (!root) throw new ScreenshotError('capture_failed', `Capture root #${rootElementId} not found.`)

  const rect = root.getBoundingClientRect()
  const width = Math.max(1, Math.round(rect.width))
  const height = Math.max(1, Math.round(rect.height))
  const clone = root.cloneNode(true) as HTMLElement
  // Styles are copied synchronously with the clone so later DOM changes cannot misalign them.
  copyComputedStyles(root, clone)
  clone.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml')
  Object.assign(clone.style, {
    width: `${width}px`,
    height: `${height}px`,
    margin: '0',
    transform: 'none',
    overflow: 'hidden',
    background: window.getComputedStyle(document.body).backgroundColor || '#111',
  })

  await document.fonts?.ready.catch(() => undefined)

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<foreignObject x="0" y="0" width="${width}" height="${height}">${new XMLSerializer().serializeToString(clone)}</foreignObject></svg>`
  const image = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`)

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new ScreenshotError('capture_failed', 'Unable to capture app screenshot.')
  context.drawImage(image, 0, 0, width, height)
  return canvas.toDataURL('image/png')
}

export async function captureScreen(): Promise<string> {
  if (!navigator.mediaDevices?.getDisplayMedia) throw new ScreenshotError('capture_failed', 'Screen capture is not supported on this device.')

  const stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'browser' } as MediaTrackConstraints, audio: false })
  const video = document.createElement('video')
  video.srcObject = stream
  video.muted = true
  video.playsInline = true
  try {
    await video.play()
    if (video.readyState < 2) await new Promise<void>(resolve => { video.onloadedmetadata = () => resolve() })
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth || window.innerWidth
    canvas.height = video.videoHeight || window.innerHeight
    const context = canvas.getContext('2d')
    if (!context) throw new ScreenshotError('capture_failed', 'Unable to read captured screenshot.')
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/png')
  } finally {
    stream.getTracks().forEach(track => track.stop())
    video.srcObject = null
  }
}

export function readImageBlob(blob: Blob): Promise<string> {
  if (!blob.type.startsWith('image/')) return Promise.reject(new ScreenshotError('not_image', 'Only image files can be attached.'))
  if (blob.size > MAX_IMAGE_BYTES) return Promise.reject(new ScreenshotError('too_large', 'Image is larger than 8 MB.'))
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new ScreenshotError('read_failed', 'Failed to read image.')))
    reader.onerror = () => reject(new ScreenshotError('read_failed', 'Failed to read image.'))
    reader.readAsDataURL(blob)
  })
}

/** Returns null when the clipboard holds no image or access is denied. */
export async function readClipboardImage(): Promise<string | null> {
  try {
    for (const item of await navigator.clipboard.read()) {
      const imageType = item.types.find(type => type.startsWith('image/'))
      if (imageType) return await readImageBlob(await item.getType(imageType))
    }
    return null
  } catch {
    return null
  }
}
