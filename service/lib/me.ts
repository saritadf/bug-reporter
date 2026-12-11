/**
 * Developer endpoints (token-authenticated, any origin):
 *   GET    /api/me         → { developer, aiKey }
 *   POST   /api/me/ai-key  { apiKey } → validates with OpenAI, encrypts, stores
 *   DELETE /api/me/ai-key  → removes the stored key
 */
import type { ServiceContext } from './context.js'
import type { Developer } from './database.js'
import { requireDeveloper } from './developers.js'
import { ApiError, jsonBody, sendJson, type ServiceRequest, type ServiceResponse } from './http.js'
import { validateOpenAiKey } from './openai-key.js'
import { encryptAiKey } from './secrets.js'

async function session(ctx: ServiceContext, developer: Developer) {
  const key = await ctx.db.getAiKey(developer.id)
  return {
    ok: true,
    developer: { id: developer.id, name: developer.name },
    aiKey: { configured: key !== null, provider: 'openai', last4: key?.last4 ?? null, updatedAt: key?.updatedAt ?? null },
  }
}

export async function handleMe(req: ServiceRequest, res: ServiceResponse, ctx: ServiceContext, subpath: string): Promise<void> {
  const developer = await requireDeveloper(req, ctx.db)

  if (subpath === '' && req.method === 'GET') {
    sendJson(res, 200, await session(ctx, developer))
    return
  }

  if (subpath === 'ai-key' && req.method === 'DELETE') {
    await ctx.db.deleteAiKey(developer.id)
    sendJson(res, 200, await session(ctx, developer))
    return
  }

  if (subpath === 'ai-key' && req.method === 'POST') {
    const raw = jsonBody(req).apiKey
    const apiKey = typeof raw === 'string' ? raw.trim() : ''
    const validation = await validateOpenAiKey(apiKey, ctx.fetch)
    if (validation === 'invalid_format') throw new ApiError(400, 'invalid_key_format', 'That does not look like an OpenAI API key (sk-…).')
    if (validation === 'rejected') throw new ApiError(422, 'invalid_key', 'OpenAI rejected this key.')
    if (validation === 'unreachable') throw new ApiError(502, 'key_validation_unavailable', 'Could not reach OpenAI to validate the key.')
    await ctx.db.upsertAiKey(developer.id, { ...encryptAiKey(apiKey, developer.id, ctx.env), last4: apiKey.slice(-4) })
    sendJson(res, 200, await session(ctx, developer))
    return
  }

  throw new ApiError(405, 'method_not_allowed', 'Method not allowed.')
}
