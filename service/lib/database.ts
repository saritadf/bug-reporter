/**
 * Supabase access through PostgREST RPC with the service-role key. All data lives in the private
 * schema `bug_reporter`; only the SECURITY DEFINER functions of the migration are reachable.
 */
import { requireEnv, type ServiceEnv } from './env.js'

export type Project = {
  id: string
  name: string
  githubRepo: string
  baseBranch: string
  allowedOrigins: string[]
  channels: Record<string, string>
  defaultChannel: string
  issueTypeChannels: Record<string, string>
  writablePaths: string[]
  installCommand: string | null
  verifyCommand: string | null
}

export type Developer = { id: string; name: string }

export type StoredAiKey = {
  provider: 'openai'
  ciphertext: string
  iv: string
  authTag: string
  last4: string
  updatedAt: string
}

export type Database = {
  getProject: (projectId: string) => Promise<Project | null>
  authenticateDeveloper: (tokenHash: string) => Promise<Developer | null>
  getAiKey: (developerId: string) => Promise<StoredAiKey | null>
  upsertAiKey: (developerId: string, key: { ciphertext: string; iv: string; authTag: string; last4: string }) => Promise<{ last4: string; updatedAt: string }>
  deleteAiKey: (developerId: string) => Promise<void>
  consumeRateLimit: (key: string, limit: number, windowSeconds: number) => Promise<boolean>
}

export class DatabaseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DatabaseError'
  }
}

export function createDatabase(env: ServiceEnv, fetchImpl: typeof fetch = fetch): Database {
  const url = requireEnv(env, 'SUPABASE_URL').replace(/\/+$/, '')
  const serviceKey = requireEnv(env, 'SUPABASE_SERVICE_ROLE_KEY')

  async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
    const response = await fetchImpl(`${url}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    })
    const text = await response.text()
    if (!response.ok) throw new DatabaseError(`${name} failed with HTTP ${response.status}: ${text.slice(0, 200)}`)
    return (text ? JSON.parse(text) : null) as T
  }

  return {
    getProject: projectId => rpc<Project | null>('bug_reporter_get_project', { p_project_id: projectId }),
    authenticateDeveloper: tokenHash => rpc<Developer | null>('bug_reporter_authenticate_developer', { p_token_hash: tokenHash }),
    getAiKey: developerId => rpc<StoredAiKey | null>('bug_reporter_get_ai_key', { p_developer_id: developerId }),
    upsertAiKey: (developerId, key) =>
      rpc('bug_reporter_upsert_ai_key', {
        p_developer_id: developerId,
        p_ciphertext: key.ciphertext,
        p_iv: key.iv,
        p_auth_tag: key.authTag,
        p_key_last4: key.last4,
      }),
    deleteAiKey: async developerId => {
      await rpc('bug_reporter_delete_ai_key', { p_developer_id: developerId })
    },
    consumeRateLimit: (key, limit, windowSeconds) =>
      rpc<boolean>('bug_reporter_consume_rate_limit', { p_key: key, p_limit: limit, p_window_seconds: windowSeconds }),
  }
}
