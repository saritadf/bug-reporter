import type { Database, Developer } from './database.js'
import { ApiError, bearerToken, type ServiceRequest } from './http.js'
import { hashDeveloperToken } from './secrets.js'

const TOKEN_PATTERN = /^brdev_[A-Za-z0-9_-]{32,128}$/

/** Resolves the personal developer token in the Authorization header, or fails with 401. */
export async function requireDeveloper(req: ServiceRequest, db: Database): Promise<Developer> {
  const token = bearerToken(req)
  if (!token) throw new ApiError(401, 'auth_required', 'A developer token is required.')
  if (!TOKEN_PATTERN.test(token)) throw new ApiError(401, 'invalid_developer_token', 'Invalid developer token.')
  const developer = await db.authenticateDeveloper(hashDeveloperToken(token))
  if (!developer) throw new ApiError(401, 'invalid_developer_token', 'Invalid developer token.')
  return developer
}
