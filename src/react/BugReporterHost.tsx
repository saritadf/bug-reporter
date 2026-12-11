import { useEffect } from 'react'
import type { BugReporterConfig } from '../core/types'
import { BugReporterRoot } from '../ui/BugReporterRoot'
import { ensureStyles } from '../ui/styles'

/** Mount once near the app root. */
export function BugReporterHost({ config }: { config: BugReporterConfig }) {
  useEffect(() => ensureStyles(document), [])
  return <BugReporterRoot config={config} />
}
