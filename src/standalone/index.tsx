/**
 * Bug reporter — standalone build for pages without a bundler (one <script>, no React needed).
 *
 *   <script src="https://cdn.jsdelivr.net/gh/saritadf/bug-reporter@v0.1.0/dist/bug-reporter.js"></script>
 *   BugReporter.init({ project: 'lista-de-casa', serviceUrl: 'https://…' })
 *   BugReporter.open({ channel: 'bugs' })
 *
 * Renders inside a Shadow DOM so page styles and widget styles never leak into each other.
 */
import { createRoot, type Root } from 'react-dom/client'
import { openBugReporter } from '../core/events'
import { DRAFT_CHANGED_EVENT, hasDraft } from '../core/model/draft'
import type { BugReporterConfig, OpenBugReporterOptions } from '../core/types'
import { BugReporterRoot } from '../ui/BugReporterRoot'
import { ensureStyles } from '../ui/styles'

const HOST_ID = 'bug-reporter-root'

let host: HTMLElement | null = null
let root: Root | null = null

function init(config: BugReporterConfig): void {
  if (!config?.project) throw new Error('BugReporter.init: "project" is required.')
  if (!host) {
    host = document.createElement('div')
    host.id = HOST_ID
    document.body.appendChild(host)
  }
  const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
  ensureStyles(shadow)
  let mount = shadow.querySelector<HTMLElement>('[data-bug-reporter-mount]')
  if (!mount) {
    mount = document.createElement('div')
    mount.setAttribute('data-bug-reporter-mount', '')
    shadow.appendChild(mount)
  }
  root ??= createRoot(mount)
  root.render(<BugReporterRoot config={config} />)
}

function destroy(): void {
  root?.unmount()
  root = null
  host?.remove()
  host = null
}

function open(options?: OpenBugReporterOptions): void {
  if (!host) throw new Error('BugReporter.open: call BugReporter.init(config) first.')
  openBugReporter(options)
}

/** Calls `listener` now and whenever a minimized draft appears or disappears. */
function onDraftChange(listener: (hasDraft: boolean) => void): () => void {
  const sync = () => listener(hasDraft())
  window.addEventListener(DRAFT_CHANGED_EVENT, sync)
  sync()
  return () => window.removeEventListener(DRAFT_CHANGED_EVENT, sync)
}

export { destroy, init, onDraftChange, open }
