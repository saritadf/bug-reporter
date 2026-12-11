import { createServiceContext } from '../lib/context.js'
import type { ServiceRequest, ServiceResponse } from '../lib/http.js'
import { route } from '../lib/router.js'

/** Single Vercel Function; vercel.json rewrites /api/<path> here as ?path=<path>. */
export default function handler(req: ServiceRequest, res: ServiceResponse): Promise<void> {
  return route(req, res, () => createServiceContext())
}
