import { requestJson } from './api-client'

export type AiKeyStatus = {
  configured: boolean
  provider: 'openai'
  last4: string | null
  updatedAt: string | null
}

export type DeveloperSession = {
  developer: { id: string; name: string }
  aiKey: AiKeyStatus
}

export function serviceEndpoint(serviceUrl: string, path: string): string {
  return `${serviceUrl.replace(/\/+$/, '')}${path}`
}

export function fetchDeveloper(serviceUrl: string, token: string): Promise<DeveloperSession> {
  return requestJson<DeveloperSession>(serviceEndpoint(serviceUrl, '/api/me'), { method: 'GET', accessToken: token })
}

export function saveAiKey(serviceUrl: string, token: string, apiKey: string): Promise<DeveloperSession> {
  return requestJson<DeveloperSession>(serviceEndpoint(serviceUrl, '/api/me/ai-key'), { method: 'POST', accessToken: token, body: { apiKey } })
}

export function deleteAiKey(serviceUrl: string, token: string): Promise<DeveloperSession> {
  return requestJson<DeveloperSession>(serviceEndpoint(serviceUrl, '/api/me/ai-key'), { method: 'DELETE', accessToken: token })
}
