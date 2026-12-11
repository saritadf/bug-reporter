/**
 * Builds the wire payload for POST /api/bug-report.
 * The Slack text format is parsed by the fixer bot (ai-bot/fixer_bot/config.py): keep the
 * "*Summary*", "*Steps to reproduce*", "*Expected*", "*Actual*", "*Environment*" and "*AI fix:*" lines stable.
 */
import type { BugReporterContext, BugSeverity } from '../types'
import { aiTierLabel, findAiModel } from './ai-models'
import type { BugReportDraft } from './draft'

const SEVERITY_ICON: Record<BugSeverity, string> = {
  critical: '🔥',
  high: '🚨',
  medium: '⚠️',
  low: 'ℹ️',
}

export type ReportEnvironment = {
  pagePath: string
  viewport: { width: number; height: number }
  defaultArea: string
}

export type BugFixMeta = {
  summary: string
  steps: string
  expected: string
  actual: string
  extraContext: string
  page: string
  area: string
  issueType: string
  acceptanceCriteria: string[]
  evidence: { screenshots: number; useScreenshotsForAi: boolean }
  aiProvider: 'openai' | ''
  aiTier: string
  aiModel?: string
  aiUseScreenshots: boolean
  severity: BugSeverity
}

export type BugReportWirePayload = {
  project: string
  title: string
  summary: string
  description: string
  issueType: string
  channel?: string
  requestAiFix: boolean
  bugFixMeta: BugFixMeta
  screenshotDataUrls: string[]
}

export function areaForPath(pagePath: string, defaultArea: string): string {
  const path = pagePath.toLowerCase()
  if (path.includes('planner')) return 'Planner'
  if (path.includes('settings')) return 'Settings'
  if (path.includes('profile')) return 'Profile'
  if (path.includes('scan')) return 'Scan'
  return defaultArea
}

export function formatNumberedSteps(steps: string): string {
  return steps
    .split('\n')
    .map(line => line.trim().replace(/^\d+[.)]\s*/, ''))
    .filter(Boolean)
    .map((line, index) => `${index + 1}. ${line}`)
    .join('\n')
}

function userLabel(context: BugReporterContext): string {
  const name = context.user?.displayName?.trim()
  const email = context.user?.email?.trim()
  if (name && email) return name.toLowerCase() === email.toLowerCase() ? email : `${name} (${email})`
  return name || email || context.user?.id?.trim() || 'anonymous'
}

function buildDescription(draft: BugReportDraft, context: BugReporterContext, env: ReportEnvironment, area: string): string {
  const icon = SEVERITY_ICON[draft.severity]
  const severityLabel = draft.severity.charAt(0).toUpperCase() + draft.severity.slice(1)
  const steps = formatNumberedSteps(draft.steps)
  const reporter = draft.reporter.trim() || userLabel(context)
  const lines = [
    `${icon} BUG — ${area}`,
    `*Severity:* ${icon} ${severityLabel}`,
    `*Summary* ${draft.summary.trim()}`,
    `*Type:* ${draft.issueType} · *Reporter:* ${reporter}`,
  ]
  if (steps) lines.push(`*Steps to reproduce*\n${steps}`)
  if (draft.expected.trim()) lines.push(`*Expected*\n${draft.expected.trim()}`)
  if (draft.actual.trim()) lines.push(`*Actual*\n${draft.actual.trim()}`)
  if (draft.extraContext.trim()) lines.push(`*Additional context*\n${draft.extraContext.trim()}`)

  const environment = [
    ...(context.details ?? []).map(detail => `• ${detail.label}: ${detail.value}`),
    `• Page: ${env.pagePath || 'unknown'} · Viewport: ${env.viewport.width}x${env.viewport.height}`,
    `• User: ${userLabel(context)}`,
  ]
  lines.push(`*Environment*\n${environment.join('\n')}`)

  const model = findAiModel(draft.aiModel)
  if (model) {
    lines.push(
      `*AI fix:* ${aiTierLabel(model.tier)} · openai · \`${model.id}\` · screenshots: ${draft.aiUseScreenshots ? 'yes' : 'no'}`,
    )
  }
  return lines.join('\n\n')
}

export function buildReportPayload(
  project: string,
  draft: BugReportDraft,
  context: BugReporterContext,
  env: ReportEnvironment,
  channel?: string,
): BugReportWirePayload {
  const area = areaForPath(env.pagePath, env.defaultArea)
  const model = findAiModel(draft.aiModel)
  const expected = draft.expected.trim()
  const actual = draft.actual.trim()

  return {
    project,
    title: `BUG — ${area}`,
    summary: draft.summary.trim(),
    description: buildDescription(draft, context, env, area),
    issueType: draft.issueType,
    ...(channel ? { channel } : {}),
    requestAiFix: model !== null,
    screenshotDataUrls: draft.screenshots,
    bugFixMeta: {
      summary: draft.summary.trim(),
      steps: formatNumberedSteps(draft.steps),
      expected,
      actual,
      extraContext: draft.extraContext.trim(),
      page: env.pagePath,
      area,
      issueType: draft.issueType,
      acceptanceCriteria: [expected, actual ? `No longer reproduces: ${actual}` : ''].filter(Boolean),
      evidence: { screenshots: draft.screenshots.length, useScreenshotsForAi: draft.aiUseScreenshots },
      aiProvider: model ? 'openai' : '',
      aiTier: model?.tier ?? '',
      ...(model ? { aiModel: model.id } : {}),
      aiUseScreenshots: model !== null && draft.aiUseScreenshots,
      severity: draft.severity,
    },
  }
}
