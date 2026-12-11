export type ServiceRequest = {
  method?: string
  url?: string
  query?: Record<string, string | string[] | undefined>
  body?: unknown
  headers?: Record<string, string | string[] | undefined>
}

export type ServiceResponse = {
  setHeader: (name: string, value: string) => void
  status: (code: number) => { json: (body: unknown) => void; end: () => void }
}

/** Failure with a stable `code` the widget maps to localized copy. */
export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

export function header(req: ServiceRequest, name: string): string | undefined {
  const raw = req.headers?.[name.toLowerCase()] ?? req.headers?.[name]
  const value = Array.isArray(raw) ? raw[0] : raw
  return value?.trim() || undefined
}

export function bearerToken(req: ServiceRequest): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(header(req, 'authorization') ?? '')
  return match ? match[1] : null
}

export function clientIp(req: ServiceRequest): string {
  return (header(req, 'x-forwarded-for') ?? '').split(',')[0].trim() || header(req, 'x-real-ip') || 'unknown'
}

export function jsonBody(req: ServiceRequest): Record<string, unknown> {
  const { body } = req
  if (!body) return {}
  if (typeof body === 'string') {
    try {
      const parsed: unknown = JSON.parse(body)
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
    } catch {
      throw new ApiError(400, 'invalid_json', 'The request body is not valid JSON.')
    }
  }
  return typeof body === 'object' ? (body as Record<string, unknown>) : {}
}

export function sendJson(res: ServiceResponse, status: number, body: Record<string, unknown>): void {
  res.status(status).json(body)
}

export function sendError(res: ServiceResponse, error: ApiError): void {
  sendJson(res, error.status, { ok: false, code: error.code, error: error.message })
}

/**
 * CORS. The widget authenticates with a bearer token (no cookies), so echoing the origin is safe;
 * the report endpoint additionally checks the origin against the project's allowlist.
 */
export function applyCors(req: ServiceRequest, res: ServiceResponse): void {
  const origin = header(req, 'origin')
  res.setHeader('Access-Control-Allow-Origin', origin ?? '*')
  res.setHeader('Vary', 'Origin')
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  res.setHeader('Access-Control-Max-Age', '600')
}
