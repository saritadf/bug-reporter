import { useCallback, useEffect, useRef, useState } from 'react'

export type BotWakeStatus = 'idle' | 'waking' | 'ready'

const WAKE_TIMEOUT_MS = 90_000

/** Pings the fixer bot's health URL so a sleeping host (Render free tier) is warm when the report lands. */
export function useBotWake(healthUrl: string | undefined) {
  const [status, setStatus] = useState<BotWakeStatus>('idle')
  const controllerRef = useRef<AbortController | null>(null)

  const cancel = useCallback(() => {
    controllerRef.current?.abort()
    controllerRef.current = null
    setStatus('idle')
  }, [])

  const wake = useCallback(() => {
    if (!healthUrl || controllerRef.current) return
    const controller = new AbortController()
    controllerRef.current = controller
    const timeoutId = window.setTimeout(() => controller.abort(), WAKE_TIMEOUT_MS)
    setStatus('waking')
    fetch(healthUrl, { signal: controller.signal })
      .then(response => {
        if (controllerRef.current === controller) setStatus(response.ok ? 'ready' : 'idle')
      })
      .catch(() => {
        if (controllerRef.current === controller) setStatus('idle')
      })
      .finally(() => {
        window.clearTimeout(timeoutId)
        if (controllerRef.current === controller) controllerRef.current = null
      })
  }, [healthUrl])

  useEffect(() => () => controllerRef.current?.abort(), [])

  return { status, wake, cancel }
}
