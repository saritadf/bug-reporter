/**
 * In-progress report, kept in sessionStorage so minimizing the modal never loses work.
 * Screenshots are data URLs: sessionStorage (not localStorage) keeps them out of long-term quota.
 */
import type { BugIssueType, BugSeverity } from '../types'
import { findAiModel, type AiModelId } from './ai-models'

const DRAFT_STORAGE_KEY = 'bug-reporter:draft:v1'
export const DRAFT_CHANGED_EVENT = 'bug-reporter:draft-changed'

export type BugReportDraft = {
  reporter: string
  issueType: BugIssueType
  severity: BugSeverity
  summary: string
  steps: string
  expected: string
  actual: string
  extraContext: string
  screenshots: string[]
  aiModel: AiModelId | null
  aiUseScreenshots: boolean
}

const SEVERITIES: readonly BugSeverity[] = ['critical', 'high', 'medium', 'low']

export function createEmptyDraft(reporter: string): BugReportDraft {
  return {
    reporter,
    issueType: 'Functionality',
    severity: 'medium',
    summary: '',
    steps: '',
    expected: '',
    actual: '',
    extraContext: '',
    screenshots: [],
    aiModel: null,
    aiUseScreenshots: false,
  }
}

/** A steps field holding only "1." / "2." prefixes counts as empty. */
export function hasMeaningfulSteps(steps: string): boolean {
  const lines = steps.split('\n').map(line => line.trim()).filter(Boolean)
  return lines.some(line => !/^\d+[.)]?\s*$/.test(line))
}

export function isDraftEmpty(draft: BugReportDraft): boolean {
  return !(
    draft.summary.trim() ||
    hasMeaningfulSteps(draft.steps) ||
    draft.expected.trim() ||
    draft.actual.trim() ||
    draft.extraContext.trim() ||
    draft.screenshots.length
  )
}

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage
  } catch {
    return null
  }
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function sanitize(raw: Record<string, unknown>, fallbackReporter: string): BugReportDraft {
  const empty = createEmptyDraft(fallbackReporter)
  const severity = SEVERITIES.find(item => item === raw.severity) ?? empty.severity
  const aiModel = findAiModel(asString(raw.aiModel))?.id ?? null
  return {
    reporter: asString(raw.reporter, fallbackReporter) || fallbackReporter,
    issueType: raw.issueType === 'Design / UX' ? 'Design / UX' : 'Functionality',
    severity,
    summary: asString(raw.summary),
    steps: hasMeaningfulSteps(asString(raw.steps)) ? asString(raw.steps) : '',
    expected: asString(raw.expected),
    actual: asString(raw.actual),
    extraContext: asString(raw.extraContext),
    screenshots: Array.isArray(raw.screenshots)
      ? raw.screenshots.filter((item): item is string => typeof item === 'string' && item.startsWith('data:image/'))
      : [],
    aiModel,
    aiUseScreenshots: aiModel !== null && raw.aiUseScreenshots === true,
  }
}

function notifyDraftChanged(): void {
  window.dispatchEvent(new CustomEvent(DRAFT_CHANGED_EVENT))
}

export function readDraft(fallbackReporter: string): BugReportDraft | null {
  const raw = storage()?.getItem(DRAFT_STORAGE_KEY)
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    const draft = sanitize(parsed as Record<string, unknown>, fallbackReporter)
    return isDraftEmpty(draft) ? null : draft
  } catch {
    return null
  }
}

export function hasDraft(): boolean {
  return readDraft('') !== null
}

export function writeDraft(draft: BugReportDraft): void {
  const store = storage()
  if (!store) return
  const wasPresent = store.getItem(DRAFT_STORAGE_KEY) !== null
  if (isDraftEmpty(draft)) {
    store.removeItem(DRAFT_STORAGE_KEY)
    if (wasPresent) notifyDraftChanged()
    return
  }
  try {
    store.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft))
  } catch {
    // Quota exceeded (large screenshots): keep text fields, drop images rather than losing everything.
    try {
      store.setItem(DRAFT_STORAGE_KEY, JSON.stringify({ ...draft, screenshots: [] }))
    } catch {
      return
    }
  }
  if (!wasPresent) notifyDraftChanged()
}

export function clearDraft(): void {
  const store = storage()
  if (!store || store.getItem(DRAFT_STORAGE_KEY) === null) return
  store.removeItem(DRAFT_STORAGE_KEY)
  notifyDraftChanged()
}
