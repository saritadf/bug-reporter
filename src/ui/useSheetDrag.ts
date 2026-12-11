import { useCallback, useRef, useState, type PointerEvent } from 'react'

const SHEET_MEDIA_QUERY = '(max-width: 639.98px)'
const DISMISS_DISTANCE_PX = 120
const DISMISS_VELOCITY_PX_PER_MS = 0.6

type DragState = { pointerId: number; startY: number; lastY: number; lastTime: number; velocity: number }

/**
 * Swipe-down-to-dismiss for the bottom sheet (phones only). Bound to the grabber + header zone so
 * scrolling the form never fights the gesture. The minimize button stays as the tap alternative.
 */
export function useSheetDrag(onDismiss: () => void) {
  const [offset, setOffset] = useState(0)
  const [phase, setPhase] = useState<'idle' | 'dragging' | 'settling'>('idle')
  const dragRef = useRef<DragState | null>(null)

  const onPointerDown = useCallback((event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || !window.matchMedia(SHEET_MEDIA_QUERY).matches) return
    if ((event.target as Element).closest('button, a, input, select, textarea')) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = { pointerId: event.pointerId, startY: event.clientY, lastY: event.clientY, lastTime: event.timeStamp, velocity: 0 }
    setPhase('dragging')
  }, [])

  const onPointerMove = useCallback((event: PointerEvent<HTMLElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const elapsed = Math.max(1, event.timeStamp - drag.lastTime)
    drag.velocity = (event.clientY - drag.lastY) / elapsed
    drag.lastY = event.clientY
    drag.lastTime = event.timeStamp
    setOffset(Math.max(0, event.clientY - drag.startY))
  }, [])

  const finish = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      const drag = dragRef.current
      if (!drag || drag.pointerId !== event.pointerId) return
      dragRef.current = null
      const distance = Math.max(0, event.clientY - drag.startY)
      if (distance > DISMISS_DISTANCE_PX || drag.velocity > DISMISS_VELOCITY_PX_PER_MS) {
        setPhase('idle')
        setOffset(0)
        onDismiss()
        return
      }
      setPhase('settling')
      setOffset(0)
    },
    [onDismiss],
  )

  return {
    offset,
    phase,
    onSettled: () => setPhase(current => (current === 'settling' ? 'idle' : current)),
    handlers: { onPointerDown, onPointerMove, onPointerUp: finish, onPointerCancel: finish },
  }
}
