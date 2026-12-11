import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { decryptAiKey, signFixGrant, verifyFixGrant } from '../lib/secrets.js'

// The fixer bot pins the same file in bot/tests/test_byok.py: both sides must agree on it.
const vectors = JSON.parse(readFileSync(new URL('../../contract/crypto-vectors.json', import.meta.url), 'utf8'))
const env = { BUG_REPORTER_SECRET: vectors.masterSecret }

describe('crypto contract with the fixer bot', () => {
  it('decrypts the shared encrypted key', () => {
    expect(decryptAiKey(vectors.encryptedAiKey, vectors.developerId, env)).toBe(vectors.aiKey)
  })

  it('signs the shared grant byte for byte and verifies it', () => {
    expect(signFixGrant(vectors.grant.claims, env)).toBe(vectors.grant.token)
    expect(verifyFixGrant(vectors.grant.token, { channelId: vectors.grant.claims.channelId, nowMs: 0 }, env)).toEqual(vectors.grant.claims)
  })
})
