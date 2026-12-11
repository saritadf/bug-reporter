import { createDatabase, type Database } from './database.js'
import type { ServiceEnv } from './env.js'

/** Everything a handler needs; tests inject fakes. */
export type ServiceContext = {
  env: ServiceEnv
  db: Database
  fetch: typeof fetch
  now: () => number
}

export function createServiceContext(env: ServiceEnv = process.env): ServiceContext {
  return { env, db: createDatabase(env), fetch: globalThis.fetch, now: Date.now }
}
