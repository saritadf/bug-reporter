/** Service configuration. Every value comes from Vercel environment variables. */
export type ServiceEnv = Record<string, string | undefined>

export class ConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ConfigError'
  }
}

export function requireEnv(env: ServiceEnv, name: string): string {
  const value = env[name]?.trim()
  if (!value) throw new ConfigError(`Missing environment variable ${name}.`)
  return value
}

export function optionalEnv(env: ServiceEnv, name: string): string | undefined {
  const value = env[name]?.trim()
  return value ? value : undefined
}
