import { useState } from 'react'
import { Loader2 } from 'lucide-react'

type SecretFieldProps = {
  id: string
  label: string
  placeholder: string
  submitLabel: string
  busyLabel: string
  busy: boolean
  disabled: boolean
  icon: React.ReactNode
  onSubmit: (value: string) => Promise<boolean>
}

/** Password-style input + submit button. A nested <form> is invalid inside the report form, so Enter is handled here. */
export function SecretField({ id, label, placeholder, submitLabel, busyLabel, busy, disabled, icon, onSubmit }: SecretFieldProps) {
  const [value, setValue] = useState('')
  const blocked = disabled || busy

  const submit = async () => {
    if (!value.trim() || blocked) return
    if (await onSubmit(value.trim())) setValue('')
  }

  return (
    <div style={{ display: 'grid', gap: '0.5rem' }}>
      <label htmlFor={id} className="br-label br-row" style={{ gap: '0.375rem', marginBottom: 0 }}>
        {icon}
        {label}
      </label>
      <div className="br-row" style={{ flexWrap: 'nowrap' }}>
        <input
          id={id}
          type="password"
          className="br-field"
          value={value}
          onChange={event => setValue(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter') {
              event.preventDefault()
              void submit()
            }
          }}
          placeholder={placeholder}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="done"
          disabled={blocked}
          style={{ flex: 1, minWidth: 0 }}
        />
        <button type="button" className="br-btn" onClick={() => void submit()} disabled={blocked || !value.trim()}>
          {busy ? <Loader2 size={16} className="br-spin" aria-hidden /> : null}
          {busy ? busyLabel : submitLabel}
        </button>
      </div>
    </div>
  )
}
