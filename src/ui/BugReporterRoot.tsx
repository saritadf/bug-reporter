import { useCallback, useEffect, useState } from 'react'
import { OPEN_BUG_REPORTER_EVENT, type OpenBugReporterDetail } from '../core/events'
import { BugReporterTextProvider } from '../core/i18n/text-context'
import { hasDraft } from '../core/model/draft'
import { captureAppView } from '../core/services/screenshot'
import type { BugReporterConfig } from '../core/types'
import { BugReportModal } from './BugReportModal'

type RootState = {
  isOpen: boolean
  channel: string | null
  initialScreenshot: string
  isPreparingScreenshot: boolean
}

const CLOSED: RootState = { isOpen: false, channel: null, initialScreenshot: '', isPreparingScreenshot: false }

/** Two frames: lets whatever opened the reporter (e.g. a menu) unmount before the capture. */
function nextPaint(): Promise<void> {
  return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
}

/** Listens for openBugReporter() and renders the modal. Shared by the React and standalone builds. */
export function BugReporterRoot({ config }: { config: BugReporterConfig }) {
  const [state, setState] = useState<RootState>(CLOSED)
  const { captureRootElementId } = config

  useEffect(() => {
    let requestId = 0
    const handleOpen = async (event: Event) => {
      const { channel, captureScreenshot } = (event as CustomEvent<OpenBugReporterDetail>).detail
      const currentRequest = ++requestId
      if (!captureScreenshot || hasDraft()) {
        setState({ ...CLOSED, isOpen: true, channel })
        return
      }
      await nextPaint()
      // The DOM clone happens synchronously inside captureAppView, before the modal mounts.
      const capture = captureAppView(captureRootElementId).catch(() => '')
      setState({ ...CLOSED, isOpen: true, channel, isPreparingScreenshot: true })
      const initialScreenshot = await capture
      if (currentRequest !== requestId) return
      setState(current => (current.isOpen ? { ...current, initialScreenshot, isPreparingScreenshot: false } : current))
    }
    window.addEventListener(OPEN_BUG_REPORTER_EVENT, handleOpen)
    return () => window.removeEventListener(OPEN_BUG_REPORTER_EVENT, handleOpen)
  }, [captureRootElementId])

  const close = useCallback(() => setState(CLOSED), [])

  return (
    <BugReporterTextProvider locale={config.locale} translate={config.translate}>
      <BugReportModal
        config={config}
        isOpen={state.isOpen}
        onClose={close}
        channel={state.channel}
        initialScreenshot={state.initialScreenshot}
        isPreparingScreenshot={state.isPreparingScreenshot}
      />
    </BugReporterTextProvider>
  )
}
