import type { BugReportWirePayload } from '../model/report-payload'
import { requestJson } from './api-client'
import { serviceEndpoint } from './developer-service'

export type SubmitReportResult = {
  channel: string | null
  aiFix: { provider: 'openai' } | null
}

/** The developer token is sent only with AI fix requests. */
export async function submitReport(serviceUrl: string, payload: BugReportWirePayload, developerToken: string | null): Promise<SubmitReportResult> {
  const data = await requestJson<SubmitReportResult>(serviceEndpoint(serviceUrl, '/api/report'), {
    method: 'POST',
    accessToken: payload.requestAiFix ? developerToken : null,
    body: payload,
  })
  return { channel: data.channel ?? null, aiFix: data.aiFix ?? null }
}
