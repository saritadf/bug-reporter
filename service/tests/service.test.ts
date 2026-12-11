// Integration tests: real service code + real Postgres (migration applied) + fake Slack/OpenAI.
// Needs a local Postgres with the migration: PGHOST/PGPORT/PGUSER (see bin/test-db.sh).
import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createDatabase } from '../lib/database'
import type { ServiceContext } from '../lib/context'
import { route } from '../lib/router'
import { decryptAiKey, verifyFixGrant } from '../lib/secrets'
import { createFakes, type Fakes } from './support/fakes'
import { createResponse, request } from './support/http'
import { startPostgrest, type TestDatabase } from './support/postgrest'

const ORIGIN = 'https://test.app'
const OPENAI_KEY = 'sk-proj-abcdefghijklmnopqrstuvwxyz0123'

let db: TestDatabase
let fakes: Fakes
let ctx: ServiceContext
let token: string
let developerId: string

beforeAll(async () => {
  db = await startPostgrest({ host: process.env.PGHOST ?? '/tmp', port: Number(process.env.PGPORT ?? 54329), user: process.env.PGUSER ?? 'postgres', database: 'postgres' })
})

afterAll(async () => {
  await db?.close()
})

beforeEach(async () => {
  await db.pool.query('truncate bug_reporter.rate_limits, bug_reporter.ai_keys, bug_reporter.developers, bug_reporter.projects cascade')
  await db.pool.query(
    `insert into bug_reporter.projects (id, name, github_repo, allowed_origins, channels, default_channel, issue_type_channels)
     values ('test-app', 'Test App', 'saritadf/test-app', $1, '{"bugs": "C0BUGSBUGS1", "design": "C0DESIGN001"}', 'bugs', '{"Design / UX": "design"}')`,
    [[ORIGIN]],
  )
  const created = await db.pool.query<{ token: string }>(`select public.bug_reporter_create_developer('Sarah') as token`)
  token = created.rows[0].token
  developerId = (await db.pool.query<{ id: string }>('select id from bug_reporter.developers')).rows[0].id
  fakes = createFakes()
  const env = {
    SUPABASE_URL: db.url,
    SUPABASE_SERVICE_ROLE_KEY: db.serviceKey,
    BUG_REPORTER_SECRET: randomBytes(32).toString('base64'),
    SLACK_BOT_TOKEN: 'xoxb-test',
    SLACK_AI_FIXER_BOT_USER_ID: 'UBOT123',
  }
  ctx = { env, db: createDatabase(env, fakes.fetch), fetch: fakes.fetch, now: Date.now }
})

async function call(method: string, path: string, init: { body?: unknown; headers?: Record<string, string> } = {}) {
  const { res, captured } = createResponse()
  await route(request(method, path, init), res, () => ctx)
  return captured
}

function report(extra: Record<string, unknown> = {}) {
  return {
    project: 'test-app',
    title: 'BUG — Planner',
    description: '*Summary* Food disappears',
    issueType: 'Functionality',
    bugFixMeta: { summary: 'Food disappears', aiModel: 'gpt-5.4', aiKeyGrant: 'forged' },
    screenshotDataUrls: [],
    ...extra,
  }
}

const fromOrigin = (headers: Record<string, string> = {}) => ({ origin: ORIGIN, 'x-forwarded-for': '203.0.113.7', ...headers })

async function storeKey() {
  return call('POST', 'me/ai-key', { body: { apiKey: OPENAI_KEY }, headers: { authorization: `Bearer ${token}` } })
}

describe('routing', () => {
  it('answers health and preflight without configuration', async () => {
    expect(await call('GET', 'health')).toMatchObject({ status: 200, body: { ok: true } })
    const preflight = await call('OPTIONS', 'report', { headers: { origin: ORIGIN } })
    expect(preflight.status).toBe(204)
    expect(preflight.headers['access-control-allow-origin']).toBe(ORIGIN)
  })

  it('returns 404 for unknown endpoints', async () => {
    expect(await call('GET', 'nope')).toMatchObject({ status: 404, body: { code: 'not_found' } })
  })
})

describe('POST /api/report', () => {
  it('rejects unknown projects and foreign origins', async () => {
    expect(await call('POST', 'report', { body: report({ project: 'ghost-app' }), headers: fromOrigin() })).toMatchObject({ status: 404, body: { code: 'unknown_project' } })
    expect(await call('POST', 'report', { body: report(), headers: fromOrigin({ origin: 'https://evil.example' }) })).toMatchObject({ status: 403, body: { code: 'origin_not_allowed' } })
    expect(await call('POST', 'report', { body: report(), headers: { 'x-forwarded-for': '1.1.1.1' } })).toMatchObject({ status: 403, body: { code: 'origin_not_allowed' } })
    expect(fakes.slackCalls).toHaveLength(0)
  })

  it('posts to the alias named by the button, and to the issue-type or default channel otherwise', async () => {
    expect(await call('POST', 'report', { body: report({ channel: '#Design' }), headers: fromOrigin() })).toMatchObject({ status: 200, body: { channel: 'design', aiFix: null } })
    expect(await call('POST', 'report', { body: report({ issueType: 'Design / UX' }), headers: fromOrigin() })).toMatchObject({ body: { channel: 'design' } })
    expect(await call('POST', 'report', { body: report(), headers: fromOrigin() })).toMatchObject({ body: { channel: 'bugs' } })
    expect(fakes.slackCalls.map(c => c.params.channel)).toEqual(['C0DESIGN001', 'C0DESIGN001', 'C0BUGSBUGS1'])
    const text = fakes.slackCalls[2].params.text
    expect(text).toContain('*Project:* Test App')
    expect(text).not.toContain('forged')
    expect(text).not.toContain('<@UBOT123>')
  })

  it('rejects channels outside the project allowlist', async () => {
    expect(await call('POST', 'report', { body: report({ channel: 'general' }), headers: fromOrigin() })).toMatchObject({ status: 400, body: { code: 'unknown_channel' } })
  })

  it('uploads screenshots and caps their number', async () => {
    const png = `data:image/png;base64,${Buffer.from('fake-png').toString('base64')}`
    expect(await call('POST', 'report', { body: report({ screenshotDataUrls: [png, png] }), headers: fromOrigin() })).toMatchObject({ status: 200 })
    expect(fakes.slackCalls.map(c => c.method)).toEqual(['files.getUploadURLExternal', 'files.getUploadURLExternal', 'files.completeUploadExternal'])
    expect(fakes.uploads).toHaveLength(2)
    expect(await call('POST', 'report', { body: report({ screenshotDataUrls: Array(7).fill(png) }), headers: fromOrigin() })).toMatchObject({ status: 413, body: { code: 'payload_too_large' } })
  })

  it('rate-limits per IP and project', async () => {
    for (let index = 0; index < 20; index += 1) {
      expect((await call('POST', 'report', { body: report(), headers: fromOrigin() })).status).toBe(200)
    }
    expect(await call('POST', 'report', { body: report(), headers: fromOrigin() })).toMatchObject({ status: 429, body: { code: 'rate_limited' } })
    expect((await call('POST', 'report', { body: report(), headers: fromOrigin({ 'x-forwarded-for': '198.51.100.9' }) })).status).toBe(200)
  })

  it('requires a valid developer token and a stored key for AI fixes', async () => {
    expect(await call('POST', 'report', { body: report({ requestAiFix: true }), headers: fromOrigin() })).toMatchObject({ status: 401, body: { code: 'auth_required' } })
    expect(await call('POST', 'report', { body: report({ requestAiFix: true }), headers: fromOrigin({ authorization: `Bearer brdev_${'q'.repeat(43)}` }) })).toMatchObject({ status: 401, body: { code: 'invalid_developer_token' } })
    expect(await call('POST', 'report', { body: report({ requestAiFix: true }), headers: fromOrigin({ authorization: `Bearer ${token}` }) })).toMatchObject({ status: 409, body: { code: 'ai_key_missing' } })
    expect(fakes.slackCalls).toHaveLength(0)
  })

  it('mentions the bot with a grant bound to project, developer and channel', async () => {
    await storeKey()
    const result = await call('POST', 'report', { body: report({ requestAiFix: true, channel: 'bugs' }), headers: fromOrigin({ authorization: `Bearer ${token}` }) })
    expect(result).toMatchObject({ status: 200, body: { aiFix: { provider: 'openai' } } })
    const text = fakes.slackCalls[0].params.text
    expect(text.startsWith('<@UBOT123>')).toBe(true)
    expect(text).toContain('requested by Sarah')
    expect(text).toContain('····0123')
    const payload = JSON.parse(/BUG_FIX_PAYLOAD: (\{.*\})$/m.exec(text)?.[1] ?? '{}') as { aiKeyGrant: string; project: string }
    expect(payload.project).toBe('test-app')
    const claims = verifyFixGrant(payload.aiKeyGrant, { channelId: 'C0BUGSBUGS1' }, ctx.env)
    expect(claims).toMatchObject({ projectId: 'test-app', developerId })
    expect(verifyFixGrant(payload.aiKeyGrant, { channelId: 'C0DESIGN001' }, ctx.env)).toBeNull()
  })
})

describe('developer endpoints', () => {
  it('authenticates with the personal token only', async () => {
    expect(await call('GET', 'me')).toMatchObject({ status: 401, body: { code: 'auth_required' } })
    expect(await call('GET', 'me', { headers: { authorization: `Bearer ${token}` } })).toMatchObject({
      status: 200,
      body: { developer: { name: 'Sarah' }, aiKey: { configured: false } },
    })
    await db.pool.query('update bug_reporter.developers set revoked_at = now()')
    expect(await call('GET', 'me', { headers: { authorization: `Bearer ${token}` } })).toMatchObject({ status: 401, body: { code: 'invalid_developer_token' } })
  })

  it('validates, encrypts and replaces the OpenAI key', async () => {
    const auth = { authorization: `Bearer ${token}` }
    expect(await call('POST', 'me/ai-key', { body: { apiKey: 'nope' }, headers: auth })).toMatchObject({ status: 400, body: { code: 'invalid_key_format' } })
    fakes.openAiStatus = 401
    expect(await call('POST', 'me/ai-key', { body: { apiKey: OPENAI_KEY }, headers: auth })).toMatchObject({ status: 422, body: { code: 'invalid_key' } })
    fakes.openAiStatus = 200
    const saved = await storeKey()
    expect(saved).toMatchObject({ status: 200, body: { aiKey: { configured: true, last4: '0123' } } })
    expect(JSON.stringify(saved.body)).not.toContain(OPENAI_KEY)

    const row = (await db.pool.query('select ciphertext, iv, auth_tag from bug_reporter.ai_keys')).rows[0]
    expect(JSON.stringify(row)).not.toContain(OPENAI_KEY)
    expect(decryptAiKey({ ciphertext: row.ciphertext, iv: row.iv, authTag: row.auth_tag }, developerId, ctx.env)).toBe(OPENAI_KEY)

    expect(await call('DELETE', 'me/ai-key', { headers: auth })).toMatchObject({ status: 200, body: { aiKey: { configured: false } } })
  })
})
