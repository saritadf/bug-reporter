import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react'

type NumberedStepsTextareaProps = {
  id: string
  /** Raw steps, one per line, without numbers. */
  value: string
  onChange: (value: string) => void
  placeholder: string
}

function toSteps(raw: string): string[] {
  return raw.trim() ? raw.split('\n') : ['']
}

function format(steps: string[]): string {
  return steps.map((step, index) => `${index + 1}. ${step}`).join('\n')
}

function stripNumbers(display: string): string[] {
  return display.trim() ? display.split('\n').map(line => line.replace(/^\d+\.\s*/, '')) : ['']
}

/** Caret offset at the start of `lineIndex`'s text, after its "N. " prefix. */
function caretAfterPrefix(steps: string[], lineIndex: number): number {
  const lines = format(steps).split('\n')
  const lineStart = lines.slice(0, lineIndex).reduce((total, line) => total + line.length + 1, 0)
  return lineStart + `${lineIndex + 1}. `.length
}

/** Textarea that keeps "1. 2. 3." numbering while the value stays plain lines. Enter splits a step. */
export function NumberedStepsTextarea({ id, value, onChange, placeholder }: NumberedStepsTextareaProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const [display, setDisplay] = useState(() => format(toSteps(value)))

  useEffect(() => {
    setDisplay(format(toSteps(value)))
  }, [value])

  const commit = (steps: string[], caretLine: number) => {
    onChange(steps.join('\n'))
    window.setTimeout(() => {
      const caret = caretAfterPrefix(steps, caretLine)
      textareaRef.current?.setSelectionRange(caret, caret)
    }, 0)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    const textarea = event.currentTarget
    const steps = stripNumbers(display)
    const before = display.slice(0, textarea.selectionStart).split('\n')
    const lineIndex = before.length - 1
    const prefixLength = (before[lineIndex] ?? '').match(/^\d+\.\s*/)?.[0].length ?? 0
    const caretInStep = (before[lineIndex] ?? '').length - prefixLength
    const current = steps[lineIndex]

    if (current !== undefined && caretInStep >= 0 && caretInStep <= current.length) {
      const next = [...steps]
      next.splice(lineIndex, 1, current.slice(0, caretInStep), current.slice(caretInStep))
      commit(next, lineIndex + 1)
      return
    }
    commit([...steps, ''], steps.length)
  }

  const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    setDisplay(event.target.value)
    onChange(stripNumbers(event.target.value).join('\n'))
  }

  return (
    <textarea
      ref={textareaRef}
      id={id}
      value={display}
      onChange={handleChange}
      onKeyDown={handleKeyDown}
      placeholder={`1. ${placeholder}`}
      rows={4}
      className="br-field"
    />
  )
}
