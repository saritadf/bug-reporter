/**
 * Minimal stand-in for Supabase's PostgREST RPC endpoint, backed by a real Postgres with the
 * migration applied. Lets the service's SQL calls run for real in tests.
 */
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import pg from 'pg'

export type TestDatabase = {
  url: string
  serviceKey: string
  pool: pg.Pool
  close: () => Promise<void>
}

const SERVICE_KEY = 'test-service-role-key'

export async function startPostgrest(connection: pg.PoolConfig): Promise<TestDatabase> {
  const pool = new pg.Pool({ ...connection, max: 4 })
  const server: Server = createServer(async (req, res) => {
    const match = /^\/rest\/v1\/rpc\/(bug_reporter_[a-z_]+)$/.exec(req.url ?? '')
    if (!match || req.method !== 'POST' || req.headers.apikey !== SERVICE_KEY) {
      res.writeHead(401).end(JSON.stringify({ message: 'unauthorized' }))
      return
    }
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk as Buffer)
    const args = JSON.parse(Buffer.concat(chunks).toString() || '{}') as Record<string, unknown>
    const names = Object.keys(args)
    const sql = `select public.${match[1]}(${names.map((name, index) => `${name} => $${index + 1}`).join(', ')}) as result`
    const client = await pool.connect()
    try {
      await client.query('set role service_role')
      const { rows } = await client.query(sql, names.map(name => args[name]))
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(rows[0]?.result ?? null))
    } catch (error) {
      res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ message: (error as Error).message }))
    } finally {
      await client.query('reset role').catch(() => undefined)
      client.release()
    }
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}`,
    serviceKey: SERVICE_KEY,
    pool,
    close: async () => {
      await new Promise<void>(resolve => server.close(() => resolve()))
      await pool.end()
    },
  }
}
