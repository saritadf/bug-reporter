import { useRef, useState, type ChangeEvent } from 'react'
import { Camera, ClipboardPaste, Loader2, Paperclip, X } from 'lucide-react'
import { describeError, useText } from '../core/i18n/text-context'
import { captureAppView, captureScreen, readClipboardImage, readImageBlob } from '../core/services/screenshot'

type ScreenshotFieldProps = {
  screenshots: string[]
  onChange: (screenshots: string[]) => void
  onError: (message: string) => void
  /** Index of the screenshot shown full size, or null. Rendered by the dialog (no nested modal). */
  onPreview: (index: number) => void
  captureRootElementId?: string
  isPreparing: boolean
  disabled: boolean
}

export function ScreenshotField({ screenshots, onChange, onError, onPreview, captureRootElementId, isPreparing, disabled }: ScreenshotFieldProps) {
  const text = useText()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [isCapturing, setIsCapturing] = useState(false)
  const busy = disabled || isPreparing || isCapturing

  const add = (image: string) => onChange([...screenshots, image])

  const handleCapture = async () => {
    setIsCapturing(true)
    try {
      add(await captureAppView(captureRootElementId).catch(() => captureScreen()))
    } catch {
      onError(text('screenshot_capture_failed'))
    } finally {
      setIsCapturing(false)
    }
  }

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      add(await readImageBlob(file))
    } catch (error) {
      onError(describeError(error, text, 'screenshot_read_failed'))
    }
  }

  const handlePaste = async () => {
    const image = await readClipboardImage()
    if (image) add(image)
    else onError(text('clipboard_empty'))
  }

  return (
    <section aria-labelledby="bug-reporter-screenshots-title" className="br-card" style={{ display: 'grid', gap: '0.75rem' }}>
      <div className="br-row br-row--between">
        <h3 id="bug-reporter-screenshots-title" className="br-label" style={{ margin: 0 }}>{text('screenshots')}</h3>
        <div className="br-row">
          <button type="button" className="br-btn" onClick={handleCapture} disabled={busy}>
            {isCapturing ? <Loader2 size={16} className="br-spin" aria-hidden /> : <Camera size={16} aria-hidden />}
            {isCapturing ? text('capturing') : text('capture')}
          </button>
          <button type="button" className="br-btn" onClick={() => fileInputRef.current?.click()} disabled={busy}>
            <Paperclip size={16} aria-hidden />
            {text('upload')}
          </button>
          <button type="button" className="br-btn" onClick={handlePaste} disabled={busy} title={text('paste_hint')}>
            <ClipboardPaste size={16} aria-hidden />
            {text('paste')}
          </button>
        </div>
      </div>

      <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFile} hidden />

      {screenshots.length > 0 ? (
        <ul className="br-thumbs">
          {screenshots.map((image, index) => (
            <li key={`${index}-${image.length}`} className="br-thumb">
              <button type="button" className="br-thumb__open" onClick={() => onPreview(index)} aria-label={text('screenshot_preview', { n: index + 1 })}>
                <img src={image} alt="" />
              </button>
              <button
                type="button"
                className="br-btn br-btn--icon br-thumb__remove"
                onClick={() => onChange(screenshots.filter((_, current) => current !== index))}
                disabled={disabled}
                aria-label={text('screenshot_remove', { n: index + 1 })}
              >
                <span className="br-thumb__remove-badge"><X size={14} aria-hidden /></span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="br-empty">
          {isPreparing ? <Loader2 size={16} className="br-spin" aria-hidden style={{ flexShrink: 0 }} /> : null}
          <span>{isPreparing ? text('screenshot_preparing') : text('screenshots_empty')}</span>
        </p>
      )}
    </section>
  )
}
