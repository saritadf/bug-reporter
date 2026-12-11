import type { ServiceRequest, ServiceResponse } from '../../lib/http'

export type Captured = { status: number; body: Record<string, unknown>; headers: Record<string, string> }

export function createResponse(): { res: ServiceResponse; captured: Captured } {
  const captured: Captured = { status: 0, body: {}, headers: {} }
  const res: ServiceResponse = {
    setHeader: (name, value) => {
      captured.headers[name.toLowerCase()] = value
    },
    status: code => ({
      json: body => {
        captured.status = code
        captured.body = body as Record<string, unknown>
      },
      end: () => {
        captured.status = code
      },
    }),
  }
  return { res, captured }
}

export function request(method: string, path: string, init: { body?: unknown; headers?: Record<string, string> } = {}): ServiceRequest {
  return { method, url: `/api/${path}`, query: { path }, body: init.body, headers: init.headers ?? {} }
}
