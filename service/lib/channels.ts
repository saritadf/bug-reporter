import type { Project } from './database.js'
import { ApiError } from './http.js'

export type ResolvedChannel = { channelId: string; alias: string }

export function normalizeAlias(value: string): string {
  return value.trim().replace(/^#/, '').toLowerCase()
}

/**
 * A button names an alias; only aliases in the project's allowlist resolve, so a client can never
 * post into an arbitrary channel the bot belongs to. No alias: issue-type mapping, then the default.
 */
export function resolveChannel(project: Project, input: { requested?: string; issueType?: string }): ResolvedChannel {
  const requested = input.requested?.trim()
  let alias: string
  if (requested) {
    alias = normalizeAlias(requested)
    if (!project.channels[alias]) {
      throw new ApiError(400, 'unknown_channel', `Channel "${requested}" is not allowed for project ${project.id}.`)
    }
  } else {
    const mapped = input.issueType ? project.issueTypeChannels[input.issueType] : undefined
    alias = mapped && project.channels[mapped] ? mapped : project.defaultChannel
  }
  const channelId = project.channels[alias]
  if (!channelId) throw new ApiError(503, 'channel_not_configured', `Project ${project.id} has no channel "${alias}".`)
  return { channelId, alias }
}
