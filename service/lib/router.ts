import type { ServiceContext } from './context.js'
import { ConfigError } from './env.js'
import { ApiError, applyCors, sendError, sendJson, type ServiceRequest, type ServiceResponse } from './http.js'
import { handleMe } from './me.js'
import { handleReport } from './report.js'

function routePath(req: ServiceRequest): string {
  const fromQuery = req.query?.path
  const raw = Array.isArray(fromQuery) ? fromQuery.join('/') : fromQuery
  const path = raw ?? (req.url ?? '').split('?')[0].replace(/^\/api\/?/, '')
  return path.replace(/^\/+|\/+$/g, '')
}

export async function route(req: ServiceRequest, res: ServiceResponse, getContext: () => ServiceContext): Promise<void> {
  applyCors(req, res)
  res.setHeader('Cache-Control', 'no-store')
  if (req.method === 'OPTIONS') {
    res.status(204).end()
    return
  }

  const path = routePath(req)
  try {
    if (path === 'health') {
      sendJson(res, 200, { ok: true, service: 'bug-reporter' })
      return
    }
    const ctx = getContext()
    if (path === 'report') return await handleReport(req, res, ctx)
    if (path === 'me' || path.startsWith('me/')) return await handleMe(req, res, ctx, path.slice(3))
    throw new ApiError(404, 'not_found', 'Unknown endpoint.')
  } catch (error) {
    if (error instanceof ApiError) {
      sendError(res, error)
      return
    }
    if (error instanceof ConfigError) {
      console.error('[bug-reporter] configuration error:', error.message)
      sendError(res, new ApiError(503, 'not_configured', 'The service is not configured.'))
      return
    }
    console.error('[bug-reporter] request failed:', error instanceof Error ? error.message : error)
    const slackFailure = error instanceof Error && error.message.startsWith('Slack ')
    sendError(res, slackFailure ? new ApiError(502, 'slack_relay_failed', 'Slack rejected the report.') : new ApiError(500, 'internal_error', 'Internal error.'))
  }
}
