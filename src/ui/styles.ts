import css from './bug-reporter.css?inline'

const STYLE_ID = 'bug-reporter-styles'

/** Injects the widget CSS once into a document head or a shadow root. */
export function ensureStyles(root: Document | ShadowRoot): void {
  const container = root instanceof Document ? root.head : root
  if (container.querySelector(`style#${STYLE_ID}`)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = css
  container.appendChild(style)
}
