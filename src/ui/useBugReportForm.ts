import { useCallback, useEffect, useState } from 'react'
import { createEmptyDraft, hasMeaningfulSteps, readDraft, writeDraft, type BugReportDraft } from '../core/model/draft'
import type { BugReporterUser } from '../core/types'

export function inferReporter(reporters: readonly string[], user: BugReporterUser): string {
  const haystack = [user.displayName, user.email].filter(Boolean).join(' ').toLowerCase()
  return reporters.find(name => haystack.includes(name.toLowerCase())) ?? reporters[0] ?? ''
}

export type DraftValidationError = 'summary' | 'steps' | 'expected' | 'actual'

/** First missing required field, in reading order. */
export function validateDraft(draft: BugReportDraft): DraftValidationError | null {
  const missing: DraftValidationError | null = !draft.summary.trim()
    ? 'summary'
    : !hasMeaningfulSteps(draft.steps)
      ? 'steps'
      : !draft.expected.trim()
        ? 'expected'
        : !draft.actual.trim()
          ? 'actual'
          : null
  return missing
}

/** Draft state that survives minimizing: loaded on open, persisted on every change. */
export function useBugReportForm(options: {
  isOpen: boolean
  reporters: readonly string[]
  user: BugReporterUser
  initialScreenshot: string
}) {
  const { isOpen, reporters, user, initialScreenshot } = options
  // null while closed or not yet loaded, so a stale in-memory draft is never persisted.
  const [draft, setDraft] = useState<BugReportDraft | null>(null)

  useEffect(() => {
    if (!isOpen) {
      setDraft(null)
      return
    }
    const reporter = inferReporter(reporters, user)
    setDraft(readDraft(reporter) ?? createEmptyDraft(reporter))
    // Only the open transition loads a draft; user identity changes must not reset typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen])

  const isLoaded = draft !== null
  useEffect(() => {
    if (!initialScreenshot || !isLoaded) return
    setDraft(current =>
      !current || current.screenshots.includes(initialScreenshot)
        ? current
        : { ...current, screenshots: [initialScreenshot, ...current.screenshots] },
    )
  }, [initialScreenshot, isLoaded])

  useEffect(() => {
    if (draft) writeDraft(draft)
  }, [draft])

  const update = useCallback(
    (patch: Partial<BugReportDraft>) => setDraft(current => (current ? { ...current, ...patch } : current)),
    [],
  )

  return { draft, update }
}
