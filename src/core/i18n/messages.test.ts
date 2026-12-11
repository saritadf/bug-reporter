import { describe, expect, it } from 'vitest'
import { createText } from './text-context'
import { interpolate, LOCALES } from './messages'

const placeholders = (value: string) => [...value.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map(match => match[1]).sort()

describe('bug reporter messages', () => {
  it.each(Object.keys(LOCALES) as Array<keyof typeof LOCALES>)('%s defines every key with the same placeholders', locale => {
    for (const [key, english] of Object.entries(LOCALES.en)) {
      const value = LOCALES[locale][key as keyof typeof LOCALES.en]
      expect(value?.trim(), `${locale}.${key}`).toBeTruthy()
      expect(placeholders(value), `${locale}.${key}`).toEqual(placeholders(english))
    }
  })

  it('interpolates i18next-style placeholders and keeps unknown ones', () => {
    expect(interpolate('Sent to {{ destination }}.', { destination: '#design' })).toBe('Sent to #design.')
    expect(interpolate('Keep {{missing}}', {})).toBe('Keep {{missing}}')
  })

  it('defaults to Spanish and lets a host translate override with the localized fallback', () => {
    expect(createText()('send')).toBe('Enviar reporte')
    expect(createText('en')('send')).toBe('Send Report')
    expect(createText('es', (key, fallback) => `${key}|${fallback}`)('send')).toBe('bug_reporter.send|Enviar reporte')
  })
})
