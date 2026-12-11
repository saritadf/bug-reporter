/** Minimal Slack Web API client: plain message, or screenshots uploaded with the text as comment. */

type SlackResult = { ok?: boolean; error?: string; upload_url?: string; file_id?: string }

const MAX_SCREENSHOTS = 6

async function slackApi(fetchImpl: typeof fetch, token: string, method: string, body: Record<string, unknown>): Promise<SlackResult> {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(body)) {
    if (value === undefined || value === null) continue
    params.set(key, typeof value === 'object' ? JSON.stringify(value) : String(value))
  }
  const response = await fetchImpl(`https://slack.com/api/${method}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' },
    body: params,
  })
  const json = (await response.json().catch(() => null)) as SlackResult | null
  if (!response.ok || !json || json.ok === false) {
    throw new Error(`Slack ${method} failed: ${json?.error ?? `HTTP ${response.status}`}`)
  }
  return json
}

function decodeImage(dataUrl: string): { mimeType: string; bytes: Buffer; extension: string } | null {
  const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/i.exec(dataUrl)
  if (!match) return null
  const mimeType = match[1].toLowerCase()
  return { mimeType, bytes: Buffer.from(match[2], 'base64'), extension: mimeType.split('/')[1] }
}

export async function postReport(
  input: { token: string; channelId: string; text: string; title: string; screenshots: string[] },
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const images = input.screenshots.slice(0, MAX_SCREENSHOTS).map(decodeImage).filter(image => image !== null)
  if (images.length === 0) {
    await slackApi(fetchImpl, input.token, 'chat.postMessage', { channel: input.channelId, text: input.text, unfurl_links: false, unfurl_media: false })
    return
  }

  const baseName = input.title.replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '') || 'bug-report'
  const files: Array<{ id: string; title: string }> = []
  for (const [index, image] of images.entries()) {
    const target = await slackApi(fetchImpl, input.token, 'files.getUploadURLExternal', {
      filename: `${baseName}-${index + 1}.${image.extension}`,
      length: image.bytes.byteLength,
    })
    if (!target.upload_url || !target.file_id) throw new Error('Slack did not return an upload URL.')
    const upload = await fetchImpl(target.upload_url, {
      method: 'POST',
      headers: { 'Content-Type': image.mimeType },
      body: new Uint8Array(image.bytes),
    })
    if (!upload.ok) throw new Error(`Slack upload failed with HTTP ${upload.status}`)
    files.push({ id: target.file_id, title: `Screenshot ${index + 1}` })
  }
  await slackApi(fetchImpl, input.token, 'files.completeUploadExternal', { files, channel_id: input.channelId, initial_comment: input.text })
}
