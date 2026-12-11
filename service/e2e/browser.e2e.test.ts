// Browser end to end: the built widget (standalone + React) in real Chrome, on another origin than the
// real service handler, which runs over HTTP against real Postgres (migration applied). Slack and
// OpenAI are faked. The last step hands the Slack message the service produced to the Python bot.
// Needs: `npm run build` in the package root, the React demo build, and bin/test-db.sh's Postgres.
import { execFile, execFileSync } from 'node:child_process'
import { promisify } from 'node:util'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright-core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createDatabase } from '../lib/database'
import { verifyFixGrant } from '../lib/secrets'
import { createFakes, type Fakes } from '../tests/support/fakes'
import { startPostgrest, type TestDatabase } from '../tests/support/postgrest'
import { startApi, startStatic, type Running } from './support/servers'

const PACKAGE_DIST = fileURLToPath(new URL('../../dist', import.meta.url))
const REACT_DEMO = fileURLToPath(new URL('./.build/react-demo', import.meta.url))
const BOT_DIR = fileURLToPath(new URL('../../bot', import.meta.url))
const OPENAI_KEY = 'sk-proj-e2eabcdefghijklmnopqrstuvwxyz9876'
const SECRET = randomBytes(32).toString('base64')
const DESIGN_CHANNEL = 'C0DESIGN001'

let db: TestDatabase
let fakes: Fakes
let api: Running
let pages: Running
let browser: Browser
let token: string

const env = () => ({
  SUPABASE_URL: db.url,
  SUPABASE_SERVICE_ROLE_KEY: db.serviceKey,
  BUG_REPORTER_SECRET: SECRET,
  SLACK_BOT_TOKEN: 'xoxb-test',
  SLACK_AI_FIXER_BOT_USER_ID: 'UBOT123',
})

function widgetConfig(extra: Record<string, unknown> = {}) {
  return JSON.stringify({ project: 'e2e-app', serviceUrl: api.url, locale: 'en', context: { user: { email: 'qa@example.com' } }, ...extra })
}

const PAGE_STYLES = `<style>
  button { background: rgb(255, 0, 0) !important; font-size: 40px !important; }
  .br-btn { outline: 9px solid rgb(0, 255, 0); }
</style>`

beforeAll(async () => {
  db = await startPostgrest({ host: process.env.PGHOST ?? '/tmp', port: Number(process.env.PGPORT ?? 54329), user: process.env.PGUSER ?? 'postgres', database: 'postgres' })
  api = await startApi(() => ({ env: env(), db: createDatabase(env(), fakes.fetch), fetch: fakes.fetch, now: Date.now }))
  pages = await startStatic(
    { '/dist/': PACKAGE_DIST, '/react/': REACT_DEMO },
    {
      '/standalone.html': () => `<!doctype html><html><head><meta name="viewport" content="width=device-width">${PAGE_STYLES}</head><body>
        <h1>Standalone demo</h1><button class="br-btn" id="report">Report design bug</button>
        <script src="/dist/bug-reporter.js"></script>
        <script>
          BugReporter.init(${widgetConfig()})
          document.getElementById('report').onclick = () => BugReporter.open({ channel: 'design' })
        </script></body></html>`,
      '/react.html': () => `<!doctype html><html><head><meta name="viewport" content="width=device-width"><base href="/react/">
        <script>window.E2E_CONFIG = ${widgetConfig()}</script></head><body><div id="app"></div>
        <script type="module" src="/react/assets/${reactBundle()}"></script></body></html>`,
    },
  )
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] })
})

afterAll(async () => {
  await browser?.close()
  await pages?.close()
  await api?.close()
  await db?.close()
})

beforeEach(async () => {
  await db.pool.query('truncate bug_reporter.rate_limits, bug_reporter.ai_keys, bug_reporter.developers, bug_reporter.projects cascade')
  await db.pool.query(
    `insert into bug_reporter.projects (id, name, github_repo, allowed_origins, channels, default_channel, writable_paths)
     values ('e2e-app', 'E2E App', 'saritadf/e2e-app', $1, '{"bugs": "C0BUGSBUGS1", "design": "${DESIGN_CHANNEL}"}', 'bugs', '{src/}')`,
    [[pages.url]],
  )
  token = (await db.pool.query<{ token: string }>(`select public.bug_reporter_create_developer('Sarah') as token`)).rows[0].token
  fakes = createFakes()
})

function reactBundle(): string {
  const html = execFileSync('cat', [`${REACT_DEMO}/index.html`], { encoding: 'utf8' })
  return /assets\/([\w-]+\.js)/.exec(html)![1]
}

async function openPage(path: string, viewport = { width: 1280, height: 900 }, origin = pages.url): Promise<Page> {
  const page = await browser.newPage({ viewport })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => message.type() === 'error' && !message.text().includes('Failed to load resource') && errors.push(message.text()))
  ;(page as Page & { errors: string[] }).errors = errors
  await page.goto(`${origin}${path}`)
  return page
}

async function fillReport(page: Page) {
  await page.getByLabel('Bug summary').fill('Save button does nothing')
  await page.getByLabel('Steps to reproduce').fill('Open settings')
  await page.getByLabel('Expected result').fill('Settings are saved')
  await page.getByLabel('Actual result').fill('Nothing happens')
}

function slackText(): string {
  const post = fakes.slackCalls.find(call => call.method === 'chat.postMessage' || call.method === 'files.completeUploadExternal')
  return post?.params.text ?? post?.params.initial_comment ?? ''
}

function slackChannel(): string {
  const post = fakes.slackCalls.find(call => call.method === 'chat.postMessage' || call.method === 'files.completeUploadExternal')
  return post?.params.channel ?? post?.params.channel_id ?? ''
}

describe('standalone build (script tag + Shadow DOM)', () => {
  it('reports to the channel named by the button, with a real screen capture', async () => {
    const page = await openPage('/standalone.html')
    await page.getByRole('button', { name: 'Report design bug' }).click()
    await expect.poll(() => page.getByRole('dialog').isVisible()).toBe(true)
    await expect.poll(() => page.getByRole('button', { name: 'Preview screenshot 1' }).count(), { timeout: 10_000 }).toBe(1)
    await fillReport(page)
    await page.getByRole('button', { name: 'Send Report' }).click()

    await expect.poll(() => page.getByText('Sent to #design.').isVisible(), { timeout: 10_000 }).toBe(true)
    expect(slackChannel()).toBe(DESIGN_CHANNEL)
    expect(slackText()).toContain('*Project:* E2E App')
    expect(slackText()).toContain('Save button does nothing')
    expect(slackText()).toContain('⚠️ BUG — App')
    expect(slackText()).toContain('qa@example.com')
    expect(fakes.uploads).toHaveLength(1)
    expect(fakes.uploads[0].bytes).toBeGreaterThan(1000)
    expect((page as Page & { errors: string[] }).errors).toEqual([])
  })

  it('keeps page and widget styles apart', async () => {
    const page = await openPage('/standalone.html')
    await page.getByRole('button', { name: 'Report design bug' }).click()
    const send = page.getByRole('button', { name: 'Send Report' })
    await send.waitFor()
    const style = await send.evaluate(element => {
      const computed = getComputedStyle(element)
      // offsetHeight: layout size, unaffected by the open animation's transform.
      return { background: computed.backgroundColor, fontSize: computed.fontSize, height: (element as HTMLElement).offsetHeight }
    })
    expect(style.background).not.toBe('rgb(255, 0, 0)')
    expect(style.fontSize).not.toBe('40px')
    expect(style.height).toBeGreaterThanOrEqual(44)
    const pageButtonOutline = await page.locator('#report').evaluate(element => getComputedStyle(element).outlineColor)
    expect(pageButtonOutline).toBe('rgb(0, 255, 0)')
  })

  it('validates required fields and focuses the first missing one inside the shadow root', async () => {
    const page = await openPage('/standalone.html')
    await page.getByRole('button', { name: 'Report design bug' }).click()
    await page.getByRole('button', { name: 'Send Report' }).click()
    await expect.poll(() => page.getByText('Describe the problem in one sentence.').isVisible()).toBe(true)
    const focused = await page.evaluate(() => document.getElementById('bug-reporter-root')?.shadowRoot?.activeElement?.id ?? '')
    expect(focused).toContain('summary')
    expect(fakes.slackCalls).toHaveLength(0)
  })

  it('shows the localized error when the page origin is not allowed', async () => {
    const page = await openPage('/standalone.html', undefined, pages.url.replace('127.0.0.1', 'localhost'))
    await page.getByRole('button', { name: 'Report design bug' }).click()
    await fillReport(page)
    await page.getByRole('button', { name: 'Send Report' }).click()
    await expect.poll(() => page.getByText('This website is not allowed to send reports for this project.').isVisible(), { timeout: 10_000 }).toBe(true)
    expect(fakes.slackCalls).toHaveLength(0)
  })
})

describe('React build', () => {
  it('signs in a developer, stores their key, and sends a fix request the Python bot accepts', async () => {
    const page = await openPage('/react.html')
    await page.getByRole('button', { name: 'Report design bug' }).click()
    await fillReport(page)
    await page.getByLabel('AI model').selectOption('gpt-5.4')

    await page.getByLabel('Developer token').fill(token)
    await page.getByRole('button', { name: 'Save Token' }).click()
    await expect.poll(() => page.getByText('Developer: Sarah').isVisible(), { timeout: 10_000 }).toBe(true)

    await page.getByLabel(/OpenAI API key/).fill(OPENAI_KEY)
    await page.getByRole('button', { name: 'Save Key' }).click()
    await expect.poll(() => page.getByText('Your OpenAI key ····9876 is ready').isVisible(), { timeout: 10_000 }).toBe(true)

    await page.getByRole('button', { name: 'Send & Request Fix' }).click()
    await expect.poll(() => page.getByText(/The fixer bot will reply in the thread/).isVisible(), { timeout: 10_000 }).toBe(true)

    const text = slackText()
    expect(slackChannel()).toBe(DESIGN_CHANNEL)
    expect(text).toContain('<@UBOT123>')
    expect(text).toContain('····9876')
    expect(text).not.toContain(OPENAI_KEY)
    expect(text).not.toContain(token)
    const grant = /"aiKeyGrant":"([^"]+)"/.exec(text)?.[1] ?? ''
    expect(verifyFixGrant(grant, { channelId: DESIGN_CHANNEL }, { BUG_REPORTER_SECRET: SECRET })).toMatchObject({ projectId: 'e2e-app' })

    // Async: the fake Supabase the bot calls runs in this process, so the event loop must stay free.
    const { stdout } = await promisify(execFile)(
      'python3',
      ['-c', 'import json,os,sys; from fixer_bot.byok import authorize_job; a = authorize_job(os.environ["REPORT_TEXT"], sys.argv[1]); print(json.dumps({"repo": a.project.github_repo, "paths": a.project.writable_paths, "key": a.api_key}))', DESIGN_CHANNEL],
      { cwd: BOT_DIR, env: { ...process.env, REPORT_TEXT: text, BUG_REPORTER_SECRET: SECRET, SUPABASE_URL: db.url, SUPABASE_SERVICE_ROLE_KEY: db.serviceKey } },
    )
    const bot = JSON.parse(stdout)
    expect(bot).toEqual({ repo: 'saritadf/e2e-app', paths: ['src/'], key: OPENAI_KEY })

    const feedback = await page.evaluate(() => (window as unknown as { E2E_FEEDBACK: unknown[] }).E2E_FEEDBACK)
    expect(feedback).toEqual(['success'])

    await page.reload()
    await page.getByRole('button', { name: 'Report design bug' }).click()
    await page.getByLabel('AI model').selectOption('gpt-5.4')
    await expect.poll(() => page.getByText('Developer: Sarah').isVisible(), { timeout: 10_000 }).toBe(true)
    expect((page as Page & { errors: string[] }).errors).toEqual([])
  })

  it('opens as a bottom sheet on a phone, with 44pt targets', async () => {
    const page = await openPage('/react.html', { width: 390, height: 844 })
    await page.getByRole('button', { name: 'Report design bug' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.waitFor()
    await dialog.evaluate(element => Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished)))
    const box = (await dialog.boundingBox())!
    expect(Math.round(box.y + box.height)).toBe(844)
    expect(box.width).toBe(390)
    for (const name of ['Send Report', 'Discard', 'Minimize and keep draft']) {
      const target = (await page.getByRole('button', { name }).boundingBox())!
      expect(Math.min(target.width, target.height), name).toBeGreaterThanOrEqual(44)
    }
  })
})
