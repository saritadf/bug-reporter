/** In-memory Slack and OpenAI, routed by URL; everything else goes to the real network stack. */
export type SlackCall = { method: string; params: Record<string, string> }

export type Fakes = {
  fetch: typeof fetch
  slackCalls: SlackCall[]
  uploads: Array<{ url: string; bytes: number }>
  openAiStatus: number
}

export function createFakes(): Fakes {
  const fakes: Fakes = {
    slackCalls: [],
    uploads: [],
    openAiStatus: 200,
    fetch: async (input, init) => {
      const url = String(input)
      if (url.startsWith('https://slack.com/api/')) {
        const method = url.slice('https://slack.com/api/'.length)
        const params = Object.fromEntries(new URLSearchParams(String(init?.body ?? '')))
        fakes.slackCalls.push({ method, params })
        const body =
          method === 'files.getUploadURLExternal'
            ? { ok: true, upload_url: `https://files.slack.test/upload/${fakes.uploads.length}`, file_id: `F${fakes.uploads.length}` }
            : { ok: true }
        return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (url.startsWith('https://files.slack.test/')) {
        fakes.uploads.push({ url, bytes: (init?.body as Uint8Array).byteLength })
        return new Response('OK', { status: 200 })
      }
      if (url.startsWith('https://api.openai.com/')) {
        return new Response('{}', { status: fakes.openAiStatus })
      }
      return fetch(input, init)
    },
  }
  return fakes
}
