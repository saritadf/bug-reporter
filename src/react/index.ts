/**
 * Bug reporter — React entry.
 *
 *   <BugReporterHost config={config} />            mount once
 *   <BugReporterButton channel="design">…</BugReporterButton>
 *   openBugReporter({ channel: 'bugs' })            programmatic open
 */
export { BugReporterHost } from './BugReporterHost'
export { BugReporterButton } from './BugReporterButton'
export { useHasBugReportDraft } from './useHasBugReportDraft'
export { openBugReporter } from '../core/events'
export type {
  BugReporterConfig,
  BugReporterContext,
  BugReporterFeedback,
  BugReporterLocale,
  BugReporterTranslate,
  BugReportSample,
  OpenBugReporterOptions,
} from '../core/types'
