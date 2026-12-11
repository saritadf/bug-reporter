import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BugReporterButton, BugReporterHost, type BugReporterConfig } from '.'

const SERVICE = 'https://reporter.test'
const TOKEN = `brdev_${'x'.repeat(43)}`

type FetchCall = { url: string; method: string; body: Record<string, unknown> | null; auth: string | null }

let calls: FetchCall[]
let keyConfigured: boolean

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function session() {
  return { ok: true, developer: { id: 'd1', name: 'Sarah' }, aiKey: { configured: keyConfigured, provider: 'openai', last4: keyConfigured ? 'wxyz' : null, updatedAt: null } }
}

function makeConfig(overrides: Partial<BugReporterConfig> = {}): BugReporterConfig {
  return { project: 'gramo', serviceUrl: SERVICE, locale: 'en', reporters: ['Sarah', 'Daniel'], context: { user: { displayName: 'Sarah' } }, ...overrides }
}

async function openAndFill(config = makeConfig(), channel?: string) {
  const user = userEvent.setup()
  render(
    <>
      <BugReporterHost config={config} />
      <BugReporterButton channel={channel} captureScreenshot={false}>Report</BugReporterButton>
    </>,
  )
  await user.click(screen.getByRole('button', { name: 'Report' }))
  await user.type(await screen.findByLabelText(/Bug summary|Resumen del bug/), 'Food disappears')
  await user.type(screen.getByLabelText(/Steps to reproduce|Pasos para reproducirlo/), 'Open planner')
  await user.type(screen.getByLabelText(/Expected result|Resultado esperado/), 'Meal stays')
  await user.type(screen.getByLabelText(/Actual result|Resultado real/), 'Meal disappears')
  return user
}

beforeEach(() => {
  calls = []
  keyConfigured = false
  vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>
    const call = { url: input, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : null, auth: headers.Authorization ?? null }
    calls.push(call)
    if (input === `${SERVICE}/api/me` || input === `${SERVICE}/api/me/ai-key`) {
      if (call.auth !== `Bearer ${TOKEN}`) return jsonResponse({ ok: false, code: 'invalid_developer_token', error: 'bad token' }, 401)
      if (input.endsWith('/ai-key') && call.method === 'POST') keyConfigured = true
      return jsonResponse(session())
    }
    if (input === `${SERVICE}/api/report`) {
      const body = call.body as { channel?: string; requestAiFix?: boolean }
      return jsonResponse({ ok: true, channel: body.channel ?? null, aiFix: body.requestAiFix ? { provider: 'openai' } : null })
    }
    throw new Error(`unexpected fetch ${input}`)
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('BugReporterHost', () => {
  it('sends a report for the project to the channel set on the button, without any token', async () => {
    const user = await openAndFill(makeConfig(), 'design')
    expect(screen.getByText('design')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Send Report' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Sent to #design.')
    const report = calls.find(call => call.url.endsWith('/api/report'))
    expect(report?.body).toMatchObject({ project: 'gramo', channel: 'design', requestAiFix: false })
    expect(report?.auth).toBeNull()
  })

  it('defaults to Spanish copy', async () => {
    const user = await openAndFill(makeConfig({ locale: undefined }))
    expect(screen.getByRole('heading', { name: /Reportar un bug/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Enviar reporte' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Enviado a Slack.')
  })

  it('requires a developer token and an OpenAI key before an AI fix, then sends with the token', async () => {
    const onFeedback = vi.fn()
    const user = await openAndFill(makeConfig({ onFeedback }))
    await user.selectOptions(screen.getByLabelText('AI model'), 'gpt-5.4')

    await user.click(screen.getByRole('button', { name: 'Send & Request Fix' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Paste your developer token')
    expect(onFeedback).toHaveBeenLastCalledWith('error')

    await user.type(screen.getByLabelText('Paste your developer token to request AI fixes'), 'not-a-token')
    await user.click(screen.getByRole('button', { name: 'Save Token' }))
    expect(await screen.findByText('This developer token is not valid. Check it or ask for a new one.')).toBeInTheDocument()

    await user.clear(screen.getByLabelText('Paste your developer token to request AI fixes'))
    await user.type(screen.getByLabelText('Paste your developer token to request AI fixes'), TOKEN)
    await user.click(screen.getByRole('button', { name: 'Save Token' }))
    expect(await screen.findByText('Developer: Sarah')).toBeInTheDocument()
    expect(localStorage.getItem('bug-reporter:developer-token')).toBe(TOKEN)

    await user.type(screen.getByLabelText('Add your OpenAI API key to run AI fixes'), 'sk-proj-abcdefghijklmnopqrstuvwxyz')
    await user.click(screen.getByRole('button', { name: 'Save Key' }))
    expect(await screen.findByText(/····wxyz is ready/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Send & Request Fix' }))
    expect(await screen.findByRole('status')).toHaveTextContent('pull request')
    const report = calls.find(call => call.url.endsWith('/api/report'))
    expect(report?.auth).toBe(`Bearer ${TOKEN}`)
    expect(report?.body).toMatchObject({ requestAiFix: true, bugFixMeta: { aiModel: 'gpt-5.4', aiProvider: 'openai' } })
    expect(onFeedback).toHaveBeenLastCalledWith('success')
  })

  it('drops a stored token the service rejects', async () => {
    localStorage.setItem('bug-reporter:developer-token', `brdev_${'z'.repeat(43)}`)
    const user = await openAndFill()
    await user.selectOptions(screen.getByLabelText('AI model'), 'gpt-5.4-mini')
    expect(await screen.findByLabelText('Paste your developer token to request AI fixes')).toBeInTheDocument()
    expect(localStorage.getItem('bug-reporter:developer-token')).toBeNull()
  })

  it('keeps the draft when minimized and requires a second tap to discard', async () => {
    const user = await openAndFill()
    await user.click(screen.getByRole('button', { name: 'Minimize and keep draft' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Report' }))
    expect(await screen.findByLabelText('Bug summary')).toHaveValue('Food disappears')

    await user.click(screen.getByRole('button', { name: 'Discard' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Tap Again to Discard' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(sessionStorage.getItem('bug-reporter:draft:v1')).toBeNull()
  })

  it('localizes server error codes', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ ok: false, code: 'origin_not_allowed', error: 'nope' }, 403)))
    const user = await openAndFill()
    await user.click(screen.getByRole('button', { name: 'Send Report' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('This website is not allowed to send reports for this project.')
  })
})
