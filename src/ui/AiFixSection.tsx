import type { CSSProperties } from 'react'
import { AlertCircle, Brain, Check, DollarSign, Loader2, Zap } from 'lucide-react'
import { useText } from '../core/i18n/text-context'
import { AI_MODEL_CHOICES, AI_TIER_ACCENT, findAiModel, type AiModelIcon, type AiModelId } from '../core/model/ai-models'
import { DeveloperPanel } from './DeveloperPanel'
import type { DeveloperController } from './useDeveloperSession'
import type { BotWakeStatus } from './useBotWake'

const ICONS: Record<AiModelIcon, typeof Zap> = { fast: Zap, balanced: Brain, deep: AlertCircle }

type AiFixSectionProps = {
  aiModel: AiModelId | null
  aiUseScreenshots: boolean
  onModelChange: (model: AiModelId | null) => void
  onUseScreenshotsChange: (value: boolean) => void
  developer: DeveloperController
  serviceAvailable: boolean
  onKeyRemoved: () => void
  botWakeStatus: BotWakeStatus
  disabled: boolean
}

export function AiFixSection({
  aiModel,
  aiUseScreenshots,
  onModelChange,
  onUseScreenshotsChange,
  developer,
  serviceAvailable,
  onKeyRemoved,
  botWakeStatus,
  disabled,
}: AiFixSectionProps) {
  const text = useText()
  const selected = findAiModel(aiModel)
  const Icon = selected ? ICONS[selected.icon] : null

  return (
    <section aria-labelledby="bug-reporter-ai-title" className="br-ai">
      <h3 id="bug-reporter-ai-title" className="br-ai__title">{text('ai_title')}</h3>

      <div>
        <label htmlFor="bug-reporter-ai-model" className="br-label">{text('ai_model')}</label>
        <select
          id="bug-reporter-ai-model"
          className="br-field"
          value={aiModel ?? ''}
          onChange={event => onModelChange(findAiModel(event.target.value)?.id ?? null)}
          disabled={disabled}
        >
          <option value="">{text('ai_none')}</option>
          {AI_MODEL_CHOICES.map(choice => (
            <option key={choice.id} value={choice.id}>
              {choice.id} — {text(choice.recommendedForKey)}
            </option>
          ))}
        </select>
      </div>

      {selected && Icon ? (
        <div className="br-model-card" style={{ '--br-accent': AI_TIER_ACCENT[selected.tier] } as CSSProperties}>
          <div className="br-model-card__head">
            <span className="br-row" style={{ gap: '0.375rem' }}>
              <span className="br-accent-icon"><Icon size={16} strokeWidth={2.25} aria-hidden /></span>
              {text(selected.labelKey)}
            </span>
            <span className="br-row br-muted" style={{ gap: 0 }} role="img" aria-label={text('ai_cost', { n: selected.costLevel })}>
              {Array.from({ length: selected.costLevel }, (_, index) => (
                <DollarSign key={index} size={14} strokeWidth={2.25} aria-hidden style={{ margin: '0 -2px' }} />
              ))}
            </span>
          </div>
          <p className="br-text-caption">{text('ai_recommended_for', { text: text(selected.recommendedForKey) })}</p>
          <p className="br-text-small br-muted">{text('ai_pr_hint')}</p>
        </div>
      ) : (
        <p className="br-text-caption br-muted">{text('ai_pick_hint')}</p>
      )}

      {selected ? (
        serviceAvailable ? (
          <DeveloperPanel controller={developer} disabled={disabled} onKeyRemoved={onKeyRemoved} />
        ) : (
          <p className="br-banner br-banner--error">
            <AlertCircle size={16} className="br-banner__icon" aria-hidden />
            <span>{text('ai_key_unavailable_build')}</span>
          </p>
        )
      ) : null}

      {selected ? (
        <label className="br-check">
          <input type="checkbox" checked={aiUseScreenshots} onChange={event => onUseScreenshotsChange(event.target.checked)} disabled={disabled} />
          <span>{text('ai_use_screenshots')}</span>
        </label>
      ) : null}

      {selected && botWakeStatus !== 'idle' ? (
        <p role="status" className="br-text-caption br-row" style={{ gap: '0.375rem' }}>
          {botWakeStatus === 'waking' ? (
            <Loader2 size={16} className="br-spin br-muted" aria-hidden />
          ) : (
            <Check size={16} strokeWidth={2.5} aria-hidden style={{ color: 'var(--br-success)' }} />
          )}
          {botWakeStatus === 'waking' ? text('ai_bot_waking') : text('ai_bot_ready')}
        </p>
      ) : null}
    </section>
  )
}
