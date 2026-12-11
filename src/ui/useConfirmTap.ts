import { useCallback, useEffect, useRef, useState } from 'react'

const CONFIRM_WINDOW_MS = 3000

/**
 * In-place confirmation for destructive actions: the first tap arms the button (its label changes),
 * a second tap within 3 s runs the action. No blocking dialog stacked over the sheet.
 */
export function useConfirmTap(action: () => void) {
  const [armed, setArmed] = useState(false)
  const timerRef = useRef<number | null>(null)

  const disarm = useCallback(() => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    timerRef.current = null
    setArmed(false)
  }, [])

  useEffect(() => disarm, [disarm])

  const tap = useCallback(() => {
    if (!armed) {
      setArmed(true)
      timerRef.current = window.setTimeout(() => setArmed(false), CONFIRM_WINDOW_MS)
      return
    }
    disarm()
    action()
  }, [armed, action, disarm])

  return { armed, tap, disarm }
}
