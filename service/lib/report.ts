/**
 * POST /api/report — relays a bug report from a registered project to Slack.
 * - Origin must be in the project's allowlist; per-IP rate limit.
 * - Channel: alias from the button, resolved through the project's channel allowlist.
 * - AI fix: developer token required; the report carries a signed, channel-bound, expiring grant
 *   naming project + developer, which the fixer bot exchanges for that developer's OpenAI key.
 */
import { createHash, randomUUID } from 'node:crypto'
import { resolveChannel } from './channels.js'
import type { ServiceContext } from './context.js'
import type { Project } from './database.js'
import { requireDeveloper } from './developers.js'
import { optionalEnv, requireEnv } from './env.js'
import { ApiError, clientIp, header, jsonBody, sendJson, type ServiceRequest, type ServiceResponse } from './http.js'
import { FIX_GRANT_TTL_MS, signFixGrant } from './secrets.js'
import { postReport } from './slack.js'

const PROJECT_ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,48}$/
const MAX_SCREENSHOTS = 6
const RATE_LIMIT = { hits: 20, windowSeconds: 600 }
const SLACK_TEXT_BUDGET = 3500

type BugFixMeta = Record<string, unknown>

function str(value: unknown, max = 4000): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function trimForSlack(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, Math.max(0, max - 18)).trimEnd()}\n...[truncated]`
}

/** Explicit whitelist: client-sent extras (e.g. a forged grant) never reach the bot. */
function payloadLine(meta: BugFixMeta, project: Project, grant: string | null): string {
  const criteria = Array.isArray(meta.acceptanceCriteria) ? meta.acceptanceCriteria : []
  const evidence = (meta.evidence ?? {}) as Record<string, unknown>
  const compact = {
    project: project.id,
    summary: trimForSlack(str(meta.summary), 180),
    steps: trimForSlack(str(meta.steps), 760),
    expected: trimForSlack(str(meta.expected), 320),
    actual: trimForSlack(str(meta.actual), 320),
    extraContext: trimForSlack(str(meta.extraContext), 320),
    page: str(meta.page, 200),
    area: str(meta.area, 80),
    issueType: str(meta.issueType, 40),
    acceptanceCriteria: criteria.filter((item): item is string => typeof item === 'string').map(item => trimForSlack(item, 160)).slice(0, 4),
    evidence: { screenshots: Number(evidence.screenshots) || 0, useScreenshotsForAi: evidence.useScreenshotsForAi === true },
    aiProvider: str(meta.aiProvider, 20),
    aiTier: str(meta.aiTier, 20),
    aiModel: str(meta.aiModel, 40),
    aiUseScreenshots: meta.aiUseScreenshots === true,
    severity: str(meta.severity, 20),
    ...(grant ? { aiKeyGrant: grant } : {}),
  }
  return `BUG_FIX_PAYLOAD: ${JSON.stringify(compact)}`
}

async function loadProject(ctx: ServiceContext, projectId: string): Promise<Project> {
  if (!PROJECT_ID_PATTERN.test(projectId)) throw new ApiError(400, 'unknown_project', 'Missing or invalid project id.')
  const project = await ctx.db.getProject(projectId)
  if (!project) throw new ApiError(404, 'unknown_project', `Project "${projectId}" is not registered.`)
  return project
}

export async function handleReport(req: ServiceRequest, res: ServiceResponse, ctx: ServiceContext): Promise<void> {
  if (req.method !== 'POST') throw new ApiError(405, 'method_not_allowed', 'Method not allowed.')
  const body = jsonBody(req)
  const project = await loadProject(ctx, str(body.project, 60))

  const origin = header(req, 'origin')
  if (!origin || !project.allowedOrigins.includes(origin)) {
    throw new ApiError(403, 'origin_not_allowed', `Origin ${origin ?? '(none)'} is not allowed for project ${project.id}.`)
  }

  const ipHash = createHash('sha256').update(clientIp(req)).digest('hex').slice(0, 32)
  if (!(await ctx.db.consumeRateLimit(`report:${project.id}:${ipHash}`, RATE_LIMIT.hits, RATE_LIMIT.windowSeconds))) {
    throw new ApiError(429, 'rate_limited', 'Too many reports. Try again in a few minutes.')
  }

  const title = str(body.title, 200) || str(body.summary, 200)
  const description = str(body.description, 12000)
  if (!title || !description) throw new ApiError(400, 'missing_fields', 'Missing required bug report fields.')
  const screenshots = Array.isArray(body.screenshotDataUrls) ? body.screenshotDataUrls.filter((item): item is string => typeof item === 'string') : []
  if (screenshots.length > MAX_SCREENSHOTS) throw new ApiError(413, 'payload_too_large', `At most ${MAX_SCREENSHOTS} screenshots.`)

  const issueType = str(body.issueType, 40)
  const channel = resolveChannel(project, { requested: str(body.channel, 80) || undefined, issueType })
  const meta = (body.bugFixMeta && typeof body.bugFixMeta === 'object' ? body.bugFixMeta : {}) as BugFixMeta

  let grant: string | null = null
  let keyNotice = ''
  if (body.requestAiFix === true) {
    const developer = await requireDeveloper(req, ctx.db)
    const key = await ctx.db.getAiKey(developer.id)
    if (!key) throw new ApiError(409, 'ai_key_missing', 'Add your OpenAI API key before requesting an AI fix.')
    grant = signFixGrant(
      { projectId: project.id, developerId: developer.id, reportId: randomUUID(), channelId: channel.channelId, expiresAtMs: ctx.now() + FIX_GRANT_TTL_MS },
      ctx.env,
    )
    keyNotice = `\n\n🔑 _AI fix requested by ${developer.name}, on their own OpenAI key (····${key.last4})._`
  }

  const line = payloadLine(meta, project, grant)
  const head = `*Project:* ${project.name}\n${description}${keyNotice}`
  let text = `${trimForSlack(head, Math.max(600, SLACK_TEXT_BUDGET - line.length - 60))}\n\n${line}`
  if (grant) {
    const botUserId = optionalEnv(ctx.env, 'SLACK_AI_FIXER_BOT_USER_ID')
    text = `${botUserId ? `<@${botUserId}>` : '@bug-fixer'}\n\n${text}`
  } else {
    text = `${text}\n\n💡 _Mention the fixer bot in this thread to request an AI fix._`
  }

  await postReport({ token: requireEnv(ctx.env, 'SLACK_BOT_TOKEN'), channelId: channel.channelId, text, title, screenshots }, ctx.fetch)
  sendJson(res, 200, { ok: true, channel: channel.alias, aiFix: grant ? { provider: 'openai' } : null })
}
