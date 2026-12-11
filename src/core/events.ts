import type { OpenBugReporterOptions } from './types'

export const OPEN_BUG_REPORTER_EVENT = 'bug-reporter:open'

export type OpenBugReporterDetail = {
  channel: string | null
  captureScreenshot: boolean
}

/** Opens the reporter from anywhere (button, shortcut, shake gesture). BugReporterHost must be mounted. */
export function openBugReporter(options: OpenBugReporterOptions = {}): void {
  const detail: OpenBugReporterDetail = {
    channel: options.channel?.trim() || null,
    captureScreenshot: options.captureScreenshot ?? true,
  }
  window.dispatchEvent(new CustomEvent<OpenBugReporterDetail>(OPEN_BUG_REPORTER_EVENT, { detail }))
}
