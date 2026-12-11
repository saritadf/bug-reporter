import { useEffect, useState } from 'react'
import { DRAFT_CHANGED_EVENT, hasDraft } from '../core/model/draft'

/** True while a minimized report is waiting (e.g. to label the button "View draft bug"). */
export function useHasBugReportDraft(): boolean {
  const [value, setValue] = useState(hasDraft)

  useEffect(() => {
    const sync = () => setValue(hasDraft())
    window.addEventListener(DRAFT_CHANGED_EVENT, sync)
    return () => window.removeEventListener(DRAFT_CHANGED_EVENT, sync)
  }, [])

  return value
}
