import { useState } from 'react'
import { AlertCircle, KeyRound, Loader2, ShieldCheck, UserRound } from 'lucide-react'
import { describeError, useText } from '../core/i18n/text-context'
import { SecretField } from './SecretField'
import type { DeveloperController } from './useDeveloperSession'
import { useConfirmTap } from './useConfirmTap'

type DeveloperPanelProps = {
  controller: DeveloperController
  disabled: boolean
  /** Called after the stored OpenAI key was deleted (host haptics). */
  onKeyRemoved: () => void
}

/**
 * Developer identity (personal token, stored on this device) and the developer's own OpenAI key,
 * stored encrypted by the service. The browser only ever sees the key's last 4 characters.
 */
export function DeveloperPanel({ controller, disabled, onKeyRemoved }: DeveloperPanelProps) {
  const text = useText()
  const { state, isMutating, mutationError } = controller
  const [isReplacing, setIsReplacing] = useState(false)
  const busy = disabled || isMutating
  const removeConfirm = useConfirmTap(() => {
    void controller.removeKey().then(removed => {
      if (removed) onKeyRemoved()
    })
  })

  const errorBanner = mutationError ? (
    <p role="alert" className="br-banner br-banner--error">
      <AlertCircle size={16} className="br-banner__icon" aria-hidden />
      <span>{describeError(mutationError, text, 'key_load_failed')}</span>
    </p>
  ) : null

  if (state.phase === 'idle' || state.phase === 'loading') {
    return (
      <p role="status" className="br-text-caption br-muted br-row" style={{ gap: '0.5rem' }}>
        <Loader2 size={14} className="br-spin" aria-hidden />
        {text('key_checking')}
      </p>
    )
  }

  if (state.phase === 'unavailable') {
    return (
      <div className="br-banner br-banner--error" style={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <span className="br-row" style={{ gap: '0.5rem' }}>
          <AlertCircle size={16} className="br-banner__icon" aria-hidden />
          {describeError(state.error, text, 'key_load_failed')}
        </span>
        <button type="button" className="br-btn" onClick={controller.refresh}>{text('key_retry')}</button>
      </div>
    )
  }

  if (state.phase === 'no-token') {
    return (
      <div style={{ display: 'grid', gap: '0.5rem' }}>
        <SecretField
          id="bug-reporter-dev-token"
          label={text('dev_token_add')}
          placeholder="brdev_…"
          submitLabel={text('dev_token_save')}
          busyLabel={text('key_validating')}
          busy={isMutating}
          disabled={disabled}
          icon={<UserRound size={16} aria-hidden />}
          onSubmit={controller.signIn}
        />
        <p className="br-text-small br-muted">{text('dev_token_help')}</p>
        {errorBanner}
      </div>
    )
  }

  const { developer, aiKey } = state.session
  const showKeyForm = !aiKey.configured || isReplacing

  return (
    <div style={{ display: 'grid', gap: '0.75rem' }}>
      <div className="br-row br-row--between">
        <span className="br-row br-text-caption" style={{ gap: '0.375rem', fontWeight: 600 }}>
          <UserRound size={16} aria-hidden />
          {text('dev_signed_in', { name: developer.name })}
        </span>
        <button type="button" className="br-btn" onClick={controller.signOut} disabled={busy}>
          {text('dev_sign_out')}
        </button>
      </div>

      {aiKey.configured && !isReplacing ? (
        <div className="br-row br-row--between">
          <span className="br-row" style={{ gap: '0.5rem', fontSize: '0.875rem', fontWeight: 600 }}>
            <ShieldCheck size={18} aria-hidden style={{ color: 'var(--br-success)' }} />
            {text('key_ready', { last4: aiKey.last4 ?? '' })}
          </span>
          <span className="br-row">
            <button type="button" className="br-btn" onClick={() => setIsReplacing(true)} disabled={busy}>
              {text('key_replace')}
            </button>
            <button type="button" className="br-btn br-btn--danger" onClick={removeConfirm.tap} disabled={busy}>
              {removeConfirm.armed ? text('key_remove_confirm') : text('key_remove')}
            </button>
          </span>
        </div>
      ) : null}

      {showKeyForm ? (
        <div style={{ display: 'grid', gap: '0.5rem' }}>
          <SecretField
            id="bug-reporter-ai-key"
            label={isReplacing ? text('key_new_label') : text('key_add_label')}
            placeholder="sk-…"
            submitLabel={text('key_save')}
            busyLabel={text('key_validating')}
            busy={isMutating}
            disabled={disabled}
            icon={<KeyRound size={16} aria-hidden />}
            onSubmit={async apiKey => {
              const saved = await controller.saveKey(apiKey)
              if (saved) setIsReplacing(false)
              return saved
            }}
          />
          {isReplacing ? (
            <button type="button" className="br-btn br-btn--end" onClick={() => setIsReplacing(false)} disabled={busy}>
              {text('key_cancel')}
            </button>
          ) : null}
          <p className="br-text-small br-muted">{text('key_help')}</p>
        </div>
      ) : null}

      {errorBanner}
    </div>
  )
}
