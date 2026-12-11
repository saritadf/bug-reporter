const OPENAI_MODELS_URL = 'https://api.openai.com/v1/models?limit=1'
const VALIDATION_TIMEOUT_MS = 10_000
const OPENAI_KEY_PATTERN = /^sk-[A-Za-z0-9_-]{20,300}$/

export type OpenAiKeyValidation = 'valid' | 'invalid_format' | 'rejected' | 'unreachable'

/** Cheapest authenticated call (list one model): proves the key works without spending tokens. */
export async function validateOpenAiKey(apiKey: string, fetchImpl: typeof fetch = fetch): Promise<OpenAiKeyValidation> {
  if (!OPENAI_KEY_PATTERN.test(apiKey)) return 'invalid_format'
  try {
    const response = await fetchImpl(OPENAI_MODELS_URL, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(VALIDATION_TIMEOUT_MS),
    })
    if (response.ok) return 'valid'
    if (response.status === 401 || response.status === 403) return 'rejected'
    return 'unreachable'
  } catch {
    return 'unreachable'
  }
}
