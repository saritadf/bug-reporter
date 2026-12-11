/** HTTP client for the bug reporter API. Errors carry the server's stable `code`. */

export class BugReporterApiError extends Error {
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.name = 'BugReporterApiError'
    this.code = code
    this.status = status
  }
}

type ApiEnvelope = { ok?: boolean; code?: string; error?: string }

export async function requestJson<T>(
  url: string,
  init: { method: 'GET' | 'POST' | 'DELETE'; accessToken?: string | null; body?: unknown },
): Promise<T> {
  const headers: Record<string, string> = {}
  if (init.body !== undefined) headers['Content-Type'] = 'application/json'
  if (init.accessToken) headers.Authorization = `Bearer ${init.accessToken}`

  let response: Response
  try {
    response = await fetch(url, {
      method: init.method,
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    })
  } catch {
    throw new BugReporterApiError('network_error', 'Network error. Check your connection and try again.', 0)
  }

  if (!(response.headers.get('content-type') ?? '').includes('application/json')) {
    throw new BugReporterApiError(
      'non_json_response',
      'The bug reporter API returned HTML instead of JSON. Check that /api/* is not rewritten to the SPA.',
      response.status,
    )
  }

  const data = (await response.json().catch(() => null)) as (T & ApiEnvelope) | null
  if (!response.ok || !data || data.ok !== true) {
    throw new BugReporterApiError(
      data?.code ?? 'request_failed',
      data?.error ?? `Request failed with HTTP ${response.status}.`,
      response.status,
    )
  }
  return data
}
