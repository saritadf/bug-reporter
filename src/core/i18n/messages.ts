/**
 * Message catalog. Keys come from the English locale; every locale must define all of them.
 * Placeholders use i18next syntax ({{name}}) so hosts can pass their own `t` as `translate`.
 */
import type { BugReporterLocale } from '../types'
import { EN } from './locales/en'
import { ES } from './locales/es'

export type MessageKey = keyof typeof EN

export type MessageCatalog = Record<MessageKey, string>

export type MessageVars = Record<string, string | number>

export const MESSAGE_NAMESPACE = 'bug_reporter'

export const LOCALES: Record<BugReporterLocale, MessageCatalog> = { en: EN, es: ES }

export function interpolate(template: string, vars?: MessageVars): string {
  if (!vars) return template
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match))
}

export function isMessageKey(key: string): key is MessageKey {
  return Object.prototype.hasOwnProperty.call(EN, key)
}
