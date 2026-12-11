import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { BugReporterApiError } from '../services/api-client'
import { ScreenshotError } from '../services/screenshot'
import type { BugReporterLocale, BugReporterTranslate } from '../types'
import { interpolate, isMessageKey, LOCALES, MESSAGE_NAMESPACE, type MessageKey, type MessageVars } from './messages'

export type Text = (key: MessageKey, vars?: MessageVars) => string

export function createText(locale: BugReporterLocale = 'es', translate?: BugReporterTranslate): Text {
  const catalog = LOCALES[locale] ?? LOCALES.es
  if (translate) return (key, vars) => translate(`${MESSAGE_NAMESPACE}.${key}`, interpolate(catalog[key], vars), vars)
  return (key, vars) => interpolate(catalog[key], vars)
}

const TextContext = createContext<Text>(createText())

export function BugReporterTextProvider({ locale, translate, children }: { locale?: BugReporterLocale; translate?: BugReporterTranslate; children: ReactNode }) {
  const text = useMemo(() => createText(locale, translate), [locale, translate])
  return <TextContext.Provider value={text}>{children}</TextContext.Provider>
}

export function useText(): Text {
  return useContext(TextContext)
}

/** Localized message for a failure: known server/client codes first, then the fallback. */
export function describeError(error: unknown, text: Text, fallback: MessageKey): string {
  if (error instanceof BugReporterApiError || error instanceof ScreenshotError) {
    const key = error instanceof ScreenshotError ? `screenshot_${error.code}` : `error_${error.code}`
    if (isMessageKey(key)) return text(key)
  }
  return text(fallback)
}
