import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { AlertCircle, AlertTriangle, CheckCircle2, Flame, Hash, Info, Loader2, Minimize2, Send, Siren, X } from 'lucide-react'
import { describeError, useText } from '../core/i18n/text-context'
import { findAiModel } from '../core/model/ai-models'
import { clearDraft } from '../core/model/draft'
import { buildReportPayload } from '../core/model/report-payload'
import { BugReporterApiError } from '../core/services/api-client'
import { readClipboardImage } from '../core/services/screenshot'
import { submitReport } from '../core/services/report-service'
import type { BugIssueType, BugReporterConfig, BugReporterContext, BugSeverity } from '../core/types'
import { AiFixSection } from './AiFixSection'
import { NumberedStepsTextarea } from './NumberedStepsTextarea'
import { ScreenshotField } from './ScreenshotField'
import { SegmentedControl, type SegmentedOption } from './SegmentedControl'
import { useBotWake } from './useBotWake'
import { useBugReportForm, validateDraft } from './useBugReportForm'
import { useConfirmTap } from './useConfirmTap'
import { useDeveloperSession } from './useDeveloperSession'
import { useSheetDrag } from './useSheetDrag'

const CLOSE_AFTER_SUCCESS_MS = 1200

/** Semantic tokens per severity; label + icon carry the meaning, color only reinforces it. */
const SEVERITY: ReadonlyArray<{ value: BugSeverity; icon: typeof Flame; accent: string }> = [
  { value: 'critical', icon: Flame, accent: 'var(--color-danger, #ff3b30)' },
  { value: 'high', icon: Siren, accent: 'var(--color-warning, #ff9500)' },
  { value: 'medium', icon: AlertTriangle, accent: 'var(--color-primary, #007aff)' },
  { value: 'low', icon: Info, accent: 'var(--color-text-secondary, #8e8e93)' },
]

type Notice = { tone: 'error' | 'success'; message: string }

function resolveContext(context: BugReporterConfig['context']): BugReporterContext {
  return (typeof context === 'function' ? context() : context) ?? {}
}

function defaultPagePath(): string {
  return `${window.location.pathname}${window.location.search}` || '/'
}

type BugReportModalProps = {
  config: BugReporterConfig
  isOpen: boolean
  onClose: () => void
  channel: string | null
  initialScreenshot: string
  isPreparingScreenshot: boolean
}

export function BugReportModal({ config, isOpen, onClose, channel, initialScreenshot, isPreparingScreenshot }: BugReportModalProps) {
  const text = useText()
  const reporters = config.reporters ?? []
  const { draft, update } = useBugReportForm({ isOpen, reporters, user: resolveContext(config.context).user ?? {}, initialScreenshot })
  const selectedModel = findAiModel(draft?.aiModel)
  const developer = useDeveloperSession(config.serviceUrl, isOpen && selectedModel !== null)
  const botWake = useBotWake(config.fixerBotHealthUrl)
  const sheetDrag = useSheetDrag(onClose)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isSent, setIsSent] = useState(false)
  const [previewIndex, setPreviewIndex] = useState<number | null>(null)
  const closeTimerRef = useRef<number | null>(null)
  // Lookups go through the dialog: inside a Shadow DOM the document cannot see the fields.
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const focusField = useCallback((id: string) => dialogRef.current?.querySelector<HTMLElement>(`#${id}`)?.focus(), [])
  const { onFeedback } = config

  const discard = useConfirmTap(
    useCallback(() => {
      clearDraft()
      onFeedback?.('destructive')
      onClose()
    }, [onClose, onFeedback]),
  )

  const showError = useCallback(
    (message: string) => {
      setNotice({ tone: 'error', message })
      onFeedback?.('error')
    },
    [onFeedback],
  )

  useEffect(
    () => () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current)
    },
    [],
  )

  useEffect(() => {
    if (!isOpen) return
    setNotice(null)
    setIsSubmitting(false)
    setIsSent(false)
    setPreviewIndex(null)
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    const { style } = document.body
    const previous = { overflow: style.overflow, overscrollBehavior: style.overscrollBehavior }
    style.overflow = 'hidden'
    style.overscrollBehavior = 'none'
    return () => {
      style.overflow = previous.overflow
      style.overscrollBehavior = previous.overscrollBehavior
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (previewIndex !== null) setPreviewIndex(null)
      else onClose()
    }
    const onPaste = async (event: ClipboardEvent) => {
      // composedPath()[0] is the real target even when the event crossed a shadow boundary.
      const origin = event.composedPath()[0]
      const target = origin instanceof Element ? origin.closest('input, textarea') : null
      if (target || !Array.from(event.clipboardData?.items ?? []).some(item => item.type.startsWith('image/'))) return
      event.preventDefault()
      const image = await readClipboardImage()
      if (image) update({ screenshots: [...(draft?.screenshots ?? []), image] })
      else showError(text('clipboard_empty'))
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('paste', onPaste)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('paste', onPaste)
    }
  }, [isOpen, onClose, update, draft?.screenshots, previewIndex, showError, text])

  const { wake, cancel } = botWake
  useEffect(() => {
    if (isOpen && selectedModel) wake()
    else cancel()
  }, [isOpen, selectedModel, wake, cancel])

  if (!isOpen || !draft) return null

  const developerReady = developer.state.phase === 'ready'
  const keyReady = developer.state.phase === 'ready' && developer.state.session.aiKey.configured
  const forwardingEnabled = config.serviceUrl !== null
  const busy = isSubmitting || isSent
  const preview = previewIndex === null ? null : draft.screenshots[previewIndex]
  const sample = config.showSampleReport ? config.sampleReport : undefined

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!config.serviceUrl) return
    const missing = validateDraft(draft)
    if (missing) {
      showError(text(`validation_${missing}`))
      focusField(`bug-reporter-${missing}`)
      return
    }
    if (selectedModel && !keyReady) {
      showError(text(developerReady ? 'ai_key_required' : 'error_auth_required'))
      focusField(developerReady ? 'bug-reporter-ai-key' : 'bug-reporter-dev-token')
      return
    }

    setNotice(null)
    setIsSubmitting(true)
    try {
      const payload = buildReportPayload(
        config.project,
        draft,
        resolveContext(config.context),
        {
          pagePath: (config.getPagePath ?? defaultPagePath)(),
          viewport: { width: window.innerWidth, height: window.innerHeight },
          defaultArea: config.defaultArea ?? 'App',
        },
        channel ?? undefined,
      )
      const result = await submitReport(config.serviceUrl, payload, developer.token)
      clearDraft()
      const destination = result.channel ? `#${result.channel}` : text('destination_slack')
      setNotice({ tone: 'success', message: text(result.aiFix ? 'sent_with_fix' : 'sent', { destination }) })
      setIsSent(true)
      onFeedback?.('success')
      closeTimerRef.current = window.setTimeout(onClose, CLOSE_AFTER_SUCCESS_MS)
    } catch (submitError) {
      if (submitError instanceof BugReporterApiError && ['ai_key_missing', 'invalid_developer_token'].includes(submitError.code)) developer.refresh()
      showError(describeError(submitError, text, 'submit_failed'))
    } finally {
      setIsSubmitting(false)
    }
  }

  const severityOptions: ReadonlyArray<SegmentedOption<BugSeverity>> = SEVERITY.map(({ value, icon: Icon, accent }) => ({
    value,
    label: text(`severity_${value}`),
    icon: <Icon size={16} />,
    accent,
  }))
  const issueTypeOptions: ReadonlyArray<SegmentedOption<BugIssueType>> = [
    { value: 'Functionality', label: text('issue_functionality') },
    { value: 'Design / UX', label: text('issue_design') },
  ]
  const dialogClassName = ['br-dialog', sheetDrag.phase === 'dragging' && 'br-dialog--dragging', sheetDrag.phase === 'settling' && 'br-dialog--settling']
    .filter(Boolean)
    .join(' ')

  return (
    <div className="br-root" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="bug-reporter-title"
        className={dialogClassName}
        style={sheetDrag.offset > 0 ? { transform: `translateY(${sheetDrag.offset}px)` } : undefined}
        onTransitionEnd={sheetDrag.onSettled}
        onClick={event => event.stopPropagation()}
      >
        <div className="br-grabber" aria-hidden="true" title={text('drag_to_minimize')} {...sheetDrag.handlers} />
        <div className="br-scroll">
          <header className="br-header">
            <div style={{ minWidth: 0 }}>
              <h2 id="bug-reporter-title" className="br-title">
                {text('title')}
                {channel ? (
                  <span className="br-chip" title={text('channel_hint')}>
                    <Hash size={12} aria-hidden />
                    {channel.replace(/^#/, '')}
                  </span>
                ) : null}
              </h2>
              <p className="br-text-caption br-muted" style={{ marginTop: '0.375rem' }}>{text('subtitle')}</p>
              {config.privacy ? (
                <p className="br-text-small br-muted" style={{ marginTop: '0.5rem' }}>
                  {config.privacy.notice}
                  {config.privacy.policyUrl ? (
                    <>
                      {' '}
                      <a className="br-link" href={config.privacy.policyUrl} target="_blank" rel="noopener noreferrer">
                        {config.privacy.policyLabel}
                      </a>
                    </>
                  ) : null}
                </p>
              ) : null}
            </div>
            <button type="button" className="br-btn br-btn--icon" onClick={onClose} aria-label={text('minimize')} title={text('minimize')}>
              <Minimize2 size={20} aria-hidden />
            </button>
          </header>

        <form id="bug-reporter-form" className="br-body" onSubmit={handleSubmit} noValidate>
          {notice ? (
            <p role={notice.tone === 'error' ? 'alert' : 'status'} className={`br-banner br-banner--${notice.tone}`}>
              {notice.tone === 'error' ? (
                <AlertCircle size={16} className="br-banner__icon" aria-hidden />
              ) : (
                <CheckCircle2 size={16} className="br-banner__icon" aria-hidden />
              )}
              <span>{notice.message}</span>
            </p>
          ) : null}
          {!forwardingEnabled ? (
            <p className="br-banner br-banner--info">
              <Info size={16} className="br-banner__icon" aria-hidden />
              <span>{text('forwarding_disabled')}</span>
            </p>
          ) : null}

          <div className="br-grid-cards">
            {reporters.length > 0 ? (
              <div className="br-card">
                <span id="bug-reporter-reporter-label" className="br-section-label">{text('reporter')}</span>
                <SegmentedControl
                  id="bug-reporter-reporter"
                  ariaLabelledBy="bug-reporter-reporter-label"
                  value={draft.reporter}
                  onChange={reporter => update({ reporter })}
                  options={reporters.map(name => ({ value: name, label: name }))}
                />
              </div>
            ) : null}
            <div className="br-card">
              <span id="bug-reporter-issue-type-label" className="br-section-label">{text('issue_type')}</span>
              <SegmentedControl
                id="bug-reporter-issue-type"
                ariaLabelledBy="bug-reporter-issue-type-label"
                value={draft.issueType}
                onChange={issueType => update({ issueType })}
                options={issueTypeOptions}
              />
            </div>
          </div>

          <div className="br-card">
            <span id="bug-reporter-severity-label" className="br-section-label">{text('severity')}</span>
            <SegmentedControl
              id="bug-reporter-severity"
              ariaLabelledBy="bug-reporter-severity-label"
              value={draft.severity}
              onChange={severity => update({ severity })}
              options={severityOptions}
              minItemRem={6.75}
            />
          </div>

          {sample ? (
            <button
              type="button"
              className="br-btn br-btn--end"
              disabled={busy}
              onClick={() => {
                update({ ...sample, issueType: 'Functionality', severity: 'medium' })
                setNotice(null)
              }}
            >
              {text('fill_sample')}
            </button>
          ) : null}

          <div>
            <label htmlFor="bug-reporter-summary" className="br-label">{text('summary_label')}</label>
            <input
              id="bug-reporter-summary"
              className="br-field"
              value={draft.summary}
              onChange={event => update({ summary: event.target.value })}
              placeholder={text('summary_placeholder')}
              enterKeyHint="next"
              autoCapitalize="sentences"
            />
          </div>

          <div>
            <label htmlFor="bug-reporter-steps" className="br-label">{text('steps_label')}</label>
            <NumberedStepsTextarea id="bug-reporter-steps" value={draft.steps} onChange={steps => update({ steps })} placeholder={text('steps_placeholder')} />
          </div>

          <ScreenshotField
            screenshots={draft.screenshots}
            onChange={screenshots => update({ screenshots })}
            onError={showError}
            onPreview={setPreviewIndex}
            captureRootElementId={config.captureRootElementId}
            isPreparing={isPreparingScreenshot}
            disabled={busy}
          />

          <div className="br-grid-2">
            <div>
              <label htmlFor="bug-reporter-expected" className="br-label">{text('expected_label')}</label>
              <textarea id="bug-reporter-expected" className="br-field" rows={3} value={draft.expected} onChange={event => update({ expected: event.target.value })} placeholder={text('expected_placeholder')} />
            </div>
            <div>
              <label htmlFor="bug-reporter-actual" className="br-label">{text('actual_label')}</label>
              <textarea id="bug-reporter-actual" className="br-field" rows={3} value={draft.actual} onChange={event => update({ actual: event.target.value })} placeholder={text('actual_placeholder')} />
            </div>
          </div>

          <div>
            <label htmlFor="bug-reporter-context" className="br-label">{text('context_label')}</label>
            <textarea id="bug-reporter-context" className="br-field" rows={2} value={draft.extraContext} onChange={event => update({ extraContext: event.target.value })} placeholder={text('context_placeholder')} />
          </div>

          <AiFixSection
            aiModel={draft.aiModel}
            aiUseScreenshots={draft.aiUseScreenshots}
            onModelChange={aiModel => update({ aiModel, aiUseScreenshots: aiModel ? draft.aiUseScreenshots : false })}
            onUseScreenshotsChange={aiUseScreenshots => update({ aiUseScreenshots })}
            developer={developer}
            serviceAvailable={forwardingEnabled}
            onKeyRemoved={() => onFeedback?.('destructive')}
            botWakeStatus={botWake.status}
            disabled={busy}
          />
          </form>
        </div>

        <footer className="br-footer">
          <button type="button" className="br-btn br-btn--danger" onClick={discard.tap} disabled={busy}>
            {discard.armed ? text('discard_confirm') : text('discard')}
          </button>
          <button type="submit" form="bug-reporter-form" className="br-btn br-btn--primary" disabled={busy || !forwardingEnabled}>
            {isSubmitting ? <Loader2 size={16} className="br-spin" aria-hidden /> : <Send size={16} aria-hidden />}
            {isSubmitting ? text('sending') : selectedModel ? text('send_with_fix') : text('send')}
          </button>
        </footer>

        {preview ? (
          <div className="br-preview" role="group" aria-label={text('screenshot_preview', { n: (previewIndex ?? 0) + 1 })}>
            <div className="br-preview__bar">
              <button type="button" className="br-btn br-btn--icon" onClick={() => setPreviewIndex(null)} aria-label={text('screenshot_close')}>
                <X size={22} aria-hidden />
              </button>
            </div>
            <img className="br-preview__image" src={preview} alt={text('screenshot_preview', { n: (previewIndex ?? 0) + 1 })} />
          </div>
        ) : null}
      </div>
    </div>
  )
}
