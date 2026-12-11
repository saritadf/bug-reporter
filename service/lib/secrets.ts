/**
 * Cryptography shared with the fixer bot (bot/fixer_bot/byok.py mirrors every constant).
 *
 * One master secret (`BUG_REPORTER_SECRET`, base64, >= 32 bytes) lives in the service and in the bot.
 * HKDF-SHA256 derives two independent keys from it:
 * - AES-256-GCM for developer OpenAI keys at rest (AAD = developer id).
 * - HMAC-SHA256 for fix grants: tokens that let the bot use one developer's key for one report.
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto'
import { ConfigError, requireEnv, type ServiceEnv } from './env.js'

const MIN_MASTER_SECRET_BYTES = 32
const HKDF_SALT = 'bug-reporter-0125'
const KEY_ENCRYPTION_INFO = 'bug-reporter/ai-key-encryption/v2'
const FIX_GRANT_INFO = 'bug-reporter/fix-grant/v2'
const GRANT_VERSION = 'v2'
const GRANT_PART_PATTERN = /^[A-Za-z0-9_-]+$/

export const FIX_GRANT_TTL_MS = 7 * 24 * 60 * 60 * 1000

export type EncryptedSecret = { ciphertext: string; iv: string; authTag: string }

export type FixGrantClaims = {
  projectId: string
  developerId: string
  reportId: string
  channelId: string
  expiresAtMs: number
}

function masterSecret(env: ServiceEnv): Buffer {
  const secret = Buffer.from(requireEnv(env, 'BUG_REPORTER_SECRET'), 'base64')
  if (secret.byteLength < MIN_MASTER_SECRET_BYTES) {
    throw new ConfigError(`BUG_REPORTER_SECRET must be base64 for at least ${MIN_MASTER_SECRET_BYTES} random bytes.`)
  }
  return secret
}

function deriveKey(info: string, env: ServiceEnv): Buffer {
  return Buffer.from(hkdfSync('sha256', masterSecret(env), HKDF_SALT, info, 32))
}

/** Developer tokens are stored as SHA-256 hex (same as the SQL admin function). */
export function hashDeveloperToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

export function encryptAiKey(plaintext: string, developerId: string, env: ServiceEnv): EncryptedSecret {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', deriveKey(KEY_ENCRYPTION_INFO, env), iv)
  cipher.setAAD(Buffer.from(developerId, 'utf8'))
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  return { ciphertext: ciphertext.toString('base64'), iv: iv.toString('base64'), authTag: cipher.getAuthTag().toString('base64') }
}

export function decryptAiKey(secret: EncryptedSecret, developerId: string, env: ServiceEnv): string {
  const decipher = createDecipheriv('aes-256-gcm', deriveKey(KEY_ENCRYPTION_INFO, env), Buffer.from(secret.iv, 'base64'))
  decipher.setAAD(Buffer.from(developerId, 'utf8'))
  decipher.setAuthTag(Buffer.from(secret.authTag, 'base64'))
  return Buffer.concat([decipher.update(Buffer.from(secret.ciphertext, 'base64')), decipher.final()]).toString('utf8')
}

function claimParts(claims: FixGrantClaims): string[] {
  return [claims.projectId, claims.developerId, claims.reportId, claims.channelId, String(claims.expiresAtMs)]
}

function sign(parts: string[], env: ServiceEnv): string {
  return createHmac('sha256', deriveKey(FIX_GRANT_INFO, env)).update([GRANT_VERSION, ...parts].join('|'), 'utf8').digest('base64url')
}

/** Token: `v2.<project>.<developer>.<report>.<channel>.<expiresAtMs>.<base64url hmac>`. */
export function signFixGrant(claims: FixGrantClaims, env: ServiceEnv): string {
  const parts = claimParts(claims)
  if (!parts.every(part => GRANT_PART_PATTERN.test(part))) throw new Error('Fix grant claims contain unsupported characters.')
  return [GRANT_VERSION, ...parts, sign(parts, env)].join('.')
}

export function verifyFixGrant(token: string, expected: { channelId: string; nowMs?: number }, env: ServiceEnv): FixGrantClaims | null {
  const parts = token.split('.')
  if (parts.length !== 7 || parts[0] !== GRANT_VERSION) return null
  const [, projectId, developerId, reportId, channelId, expiresRaw, signature] = parts
  const expiresAtMs = Number(expiresRaw)
  if (!Number.isSafeInteger(expiresAtMs)) return null
  const claims: FixGrantClaims = { projectId, developerId, reportId, channelId, expiresAtMs }
  const expectedSignature = Buffer.from(sign(claimParts(claims), env))
  const provided = Buffer.from(signature)
  if (expectedSignature.byteLength !== provided.byteLength || !timingSafeEqual(expectedSignature, provided)) return null
  if (channelId !== expected.channelId || expiresAtMs <= (expected.nowMs ?? Date.now())) return null
  return claims
}
