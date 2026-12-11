/**
 * Personal developer token, kept per origin in localStorage. It identifies the developer to the shared
 * service (AI fixes, OpenAI key management) independently of each app's own login.
 */
const TOKEN_STORAGE_KEY = 'bug-reporter:developer-token'
const TOKEN_PATTERN = /^brdev_[A-Za-z0-9_-]{32,128}$/

export function isDeveloperTokenFormat(token: string): boolean {
  return TOKEN_PATTERN.test(token.trim())
}

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

export function readDeveloperToken(): string | null {
  const token = storage()?.getItem(TOKEN_STORAGE_KEY)?.trim()
  return token && isDeveloperTokenFormat(token) ? token : null
}

export function writeDeveloperToken(token: string): void {
  storage()?.setItem(TOKEN_STORAGE_KEY, token.trim())
}

export function clearDeveloperToken(): void {
  storage()?.removeItem(TOKEN_STORAGE_KEY)
}
