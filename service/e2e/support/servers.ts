/** Local HTTP servers for browser tests: the real service handler, and static pages on another origin. */
import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join, normalize } from 'node:path'
import type { ServiceContext } from '../../lib/context'
import type { ServiceRequest, ServiceResponse } from '../../lib/http'
import { route } from '../../lib/router'

export type Running = { url: string; port: number; close: () => Promise<void> }

const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.map': 'application/json', '.css': 'text/css' }

async function listen(server: Server): Promise<Running> {
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return { url: `http://127.0.0.1:${port}`, port, close: () => new Promise(resolve => server.close(() => resolve())) }
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

/** Serves /api/<path> like vercel.json does: same handler, path passed as ?path=. */
export function startApi(context: () => ServiceContext): Promise<Running> {
  return listen(
    createServer(async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const path = url.pathname.replace(/^\/api\/?/, '')
      const raw = await readBody(req)
      const request: ServiceRequest = {
        method: req.method,
        url: req.url,
        query: { path },
        headers: req.headers,
        body: raw ? JSON.parse(raw) : undefined,
      }
      const response: ServiceResponse = {
        setHeader: (name, value) => res.setHeader(name, value),
        status: code => ({
          json: body => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body)),
          end: () => res.writeHead(code).end(),
        }),
      }
      await route(request, response, context)
    }),
  )
}

/** Static files from `roots` (url prefix -> folder) plus generated HTML pages. */
export function startStatic(roots: Record<string, string>, pages: Record<string, () => string>): Promise<Running> {
  return listen(
    createServer(async (req, res) => {
      const pathname = new URL(req.url ?? '/', 'http://localhost').pathname
      const page = pages[pathname]
      if (page) {
        res.writeHead(200, { 'content-type': 'text/html' }).end(page())
        return
      }
      const prefix = Object.keys(roots).find(candidate => pathname.startsWith(candidate))
      if (!prefix) {
        res.writeHead(404).end()
        return
      }
      const relative = normalize(pathname.slice(prefix.length)).replace(/^(\.\.(\/|$))+/, '')
      try {
        const file = await readFile(join(roots[prefix], relative))
        res.writeHead(200, { 'content-type': MIME[extname(relative)] ?? 'application/octet-stream' }).end(file)
      } catch {
        res.writeHead(404).end()
      }
    }),
  )
}
