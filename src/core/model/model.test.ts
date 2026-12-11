import { describe, expect, it, vi } from 'vitest'
import { inferReporter, validateDraft } from '../../ui/useBugReportForm'
import { findAiModel } from './ai-models'
import { isDeveloperTokenFormat, readDeveloperToken, writeDeveloperToken, clearDeveloperToken } from './developer-token'
import { clearDraft, createEmptyDraft, DRAFT_CHANGED_EVENT, hasDraft, hasMeaningfulSteps, readDraft, writeDraft } from './draft'
import { areaForPath, buildReportPayload, formatNumberedSteps } from './report-payload'

const context = {
  user: { id: 'u1', email: 'sarah@example.com', displayName: 'Sarah' },
  details: [{ label: 'Language', value: 'es' }],
}
const env = { pagePath: '/app/planner', viewport: { width: 390, height: 844 }, defaultArea: 'App' }

function filledDraft() {
  return { ...createEmptyDraft('Sarah'), summary: 'Food disappears', steps: 'Open planner\nSave meal', expected: 'Meal stays', actual: 'Meal disappears' }
}

describe('draft storage', () => {
  it('treats numbered placeholders as empty steps', () => {
    expect(hasMeaningfulSteps('1.\n2. ')).toBe(false)
    expect(hasMeaningfulSteps('1. Open planner')).toBe(true)
  })

  it('persists, sanitizes and clears drafts with change events', () => {
    const listener = vi.fn()
    window.addEventListener(DRAFT_CHANGED_EVENT, listener)
    writeDraft(createEmptyDraft('Sarah'))
    expect(hasDraft()).toBe(false)
    writeDraft({ ...filledDraft(), screenshots: ['data:image/png;base64,AAA', 'javascript:alert(1)'] })
    expect(readDraft('Daniel')?.screenshots).toEqual(['data:image/png;base64,AAA'])
    clearDraft()
    expect(hasDraft()).toBe(false)
    expect(listener).toHaveBeenCalledTimes(2)
    window.removeEventListener(DRAFT_CHANGED_EVENT, listener)
  })

  it('ignores corrupted storage and unknown AI models', () => {
    sessionStorage.setItem('bug-reporter:draft:v1', '{not json')
    expect(readDraft('Sarah')).toBeNull()
    sessionStorage.setItem('bug-reporter:draft:v1', JSON.stringify({ ...filledDraft(), aiModel: 'cursor-agent', aiUseScreenshots: true }))
    expect(readDraft('Sarah')).toMatchObject({ aiModel: null, aiUseScreenshots: false })
  })
})

describe('developer token', () => {
  it('accepts only brdev_ tokens and stores them per origin', () => {
    expect(isDeveloperTokenFormat('sk-proj-123')).toBe(false)
    const token = `brdev_${'a'.repeat(43)}`
    expect(isDeveloperTokenFormat(token)).toBe(true)
    writeDeveloperToken(` ${token} `)
    expect(readDeveloperToken()).toBe(token)
    clearDeveloperToken()
    expect(readDeveloperToken()).toBeNull()
  })
})

describe('report payload', () => {
  it('renumbers steps and maps areas', () => {
    expect(formatNumberedSteps('3. Open\n\n  Save  ')).toBe('1. Open\n2. Save')
    expect(areaForPath('/app/planner', 'Food Tracker')).toBe('Planner')
    expect(areaForPath('/', 'Lista de casa')).toBe('Lista de casa')
  })

  it('builds a report-only payload for the project and channel', () => {
    const payload = buildReportPayload('gramo', filledDraft(), context, env, 'design')
    expect(payload).toMatchObject({ project: 'gramo', title: 'BUG — Planner', channel: 'design', requestAiFix: false })
    expect(payload.description).toContain('*Steps to reproduce*\n1. Open planner\n2. Save meal')
    expect(payload.description).toContain('• Language: es')
    expect(payload.description).not.toContain('*AI fix:*')
  })

  it('works without any context and keeps the bot-parsed AI fix line stable', () => {
    const payload = buildReportPayload('lista-de-casa', { ...filledDraft(), aiModel: 'gpt-5.4', aiUseScreenshots: true }, {}, { ...env, pagePath: '/' })
    expect(payload.channel).toBeUndefined()
    expect(payload.description).toContain('• User: anonymous')
    expect(payload.description).toContain('*AI fix:* Medium fix · openai · `gpt-5.4` · screenshots: yes')
    expect(payload.bugFixMeta).toMatchObject({ aiProvider: 'openai', aiTier: 'medium', aiModel: 'gpt-5.4', aiUseScreenshots: true })
  })
})

describe('form rules', () => {
  it('validates required fields in reading order', () => {
    expect(validateDraft(createEmptyDraft(''))).toBe('summary')
    expect(validateDraft({ ...filledDraft(), steps: '1. ' })).toBe('steps')
    expect(validateDraft({ ...filledDraft(), actual: ' ' })).toBe('actual')
    expect(validateDraft(filledDraft())).toBeNull()
  })

  it('infers the reporter from the user', () => {
    expect(inferReporter(['Sarah', 'Daniel'], { email: 'daniel@x.com' })).toBe('Daniel')
    expect(inferReporter(['Sarah', 'Daniel'], {})).toBe('Sarah')
    expect(inferReporter([], {})).toBe('')
  })

  it('knows only OpenAI models', () => {
    expect(findAiModel('gpt-5.4-mini')?.tier).toBe('easy')
    expect(findAiModel('cursor-agent')).toBeNull()
  })
})
