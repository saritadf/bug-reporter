import { useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { Check } from 'lucide-react'

export type SegmentedOption<T extends string> = {
  value: T
  label: string
  icon?: ReactNode
  /** Semantic token (CSS color value) used for the selected state and icon. */
  accent?: string
}

type SegmentedControlProps<T extends string> = {
  id: string
  value: T
  options: ReadonlyArray<SegmentedOption<T>>
  onChange: (value: T) => void
  ariaLabelledBy: string
  /** Narrowest option width in rem; options wrap into more rows below it. */
  minItemRem?: number
}

const NAVIGATION_KEYS: Record<string, (index: number, count: number) => number> = {
  ArrowRight: (index, count) => (index + 1) % count,
  ArrowDown: (index, count) => (index + 1) % count,
  ArrowLeft: (index, count) => (index - 1 + count) % count,
  ArrowUp: (index, count) => (index - 1 + count) % count,
  Home: () => 0,
  End: (_index, count) => count - 1,
}

/** Radio-group semantics with roving focus (WAI-ARIA radio group pattern). */
export function SegmentedControl<T extends string>({ id, value, options, onChange, ariaLabelledBy, minItemRem = 6 }: SegmentedControlProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null)

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const move = NAVIGATION_KEYS[event.key]
    const currentIndex = options.findIndex(option => option.value === value)
    if (!move || currentIndex === -1) return
    event.preventDefault()
    const next = options[move(currentIndex, options.length)]
    if (!next) return
    onChange(next.value)
    const buttons = containerRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
    buttons?.[options.indexOf(next)]?.focus()
  }

  return (
    <div
      ref={containerRef}
      id={id}
      role="radiogroup"
      aria-labelledby={ariaLabelledBy}
      onKeyDown={handleKeyDown}
      className="br-segmented"
      style={{ '--br-segment-min': `${minItemRem}rem` } as CSSProperties}
    >
      {options.map(option => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.value)}
            className="br-segment"
            style={option.accent ? ({ '--br-accent': option.accent } as CSSProperties) : undefined}
          >
            {option.icon ? <span aria-hidden="true" className="br-segment__icon">{option.icon}</span> : null}
            <span>{option.label}</span>
            {selected && !option.icon ? <Check size={14} strokeWidth={2.5} aria-hidden /> : null}
          </button>
        )
      })}
    </div>
  )
}
