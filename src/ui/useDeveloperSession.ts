import { useCallback, useEffect, useState } from 'react'
import { clearDeveloperToken, isDeveloperTokenFormat, readDeveloperToken, writeDeveloperToken } from '../core/model/developer-token'
import { BugReporterApiError } from '../core/services/api-client'
import { deleteAiKey, fetchDeveloper, saveAiKey, type DeveloperSession } from '../core/services/developer-service'

/** Errors stay raw; the UI localizes them with describeError(). */
export type DeveloperState =
  | { phase: 'idle' }
  | { phase: 'loading' }
  | { phase: 'no-token' }
  | { phase: 'unavailable'; error: unknown }
  | { phase: 'ready'; session: DeveloperSession }

export type DeveloperController = {
  state: DeveloperState
  isMutating: boolean
  mutationError: unknown
  signIn: (token: string) => Promise<boolean>
  signOut: () => void
  saveKey: (apiKey: string) => Promise<boolean>
  removeKey: () => Promise<boolean>
  refresh: () => void
  /** Token of the signed-in developer, or null. */
  token: string | null
}

const INVALID_TOKEN = new BugReporterApiError('invalid_developer_token', 'Invalid developer token.', 401)

export function useDeveloperSession(serviceUrl: string | null, enabled: boolean): DeveloperController {
  const [token, setToken] = useState<string | null>(() => readDeveloperToken())
  const [state, setState] = useState<DeveloperState>({ phase: 'idle' })
  const [isMutating, setIsMutating] = useState(false)
  const [mutationError, setMutationError] = useState<unknown>(null)
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    if (!enabled || !serviceUrl) return
    if (!token) {
      setState({ phase: 'no-token' })
      return
    }
    let cancelled = false
    setState({ phase: 'loading' })
    fetchDeveloper(serviceUrl, token)
      .then(session => {
        if (!cancelled) setState({ phase: 'ready', session })
      })
      .catch((error: unknown) => {
        if (cancelled) return
        if (error instanceof BugReporterApiError && error.code === 'invalid_developer_token') {
          clearDeveloperToken()
          setToken(null)
          setMutationError(error)
          setState({ phase: 'no-token' })
        } else {
          setState({ phase: 'unavailable', error })
        }
      })
    return () => {
      cancelled = true
    }
  }, [enabled, serviceUrl, token, reloadToken])

  const signIn = useCallback(
    async (candidate: string): Promise<boolean> => {
      const trimmed = candidate.trim()
      setMutationError(null)
      if (!isDeveloperTokenFormat(trimmed)) {
        setMutationError(INVALID_TOKEN)
        return false
      }
      if (!serviceUrl) return false
      setIsMutating(true)
      try {
        const session = await fetchDeveloper(serviceUrl, trimmed)
        writeDeveloperToken(trimmed)
        setToken(trimmed)
        setState({ phase: 'ready', session })
        return true
      } catch (error) {
        setMutationError(error)
        return false
      } finally {
        setIsMutating(false)
      }
    },
    [serviceUrl],
  )

  const signOut = useCallback(() => {
    clearDeveloperToken()
    setToken(null)
    setMutationError(null)
    setState({ phase: 'no-token' })
  }, [])

  const mutate = useCallback(
    async (operation: (url: string, token: string) => Promise<DeveloperSession>): Promise<boolean> => {
      if (!serviceUrl || !token) return false
      setIsMutating(true)
      setMutationError(null)
      try {
        setState({ phase: 'ready', session: await operation(serviceUrl, token) })
        return true
      } catch (error) {
        setMutationError(error)
        return false
      } finally {
        setIsMutating(false)
      }
    },
    [serviceUrl, token],
  )

  return {
    state,
    isMutating,
    mutationError,
    signIn,
    signOut,
    saveKey: useCallback((apiKey: string) => mutate((url, current) => saveAiKey(url, current, apiKey)), [mutate]),
    removeKey: useCallback(() => mutate(deleteAiKey), [mutate]),
    refresh: useCallback(() => setReloadToken(value => value + 1), []),
    token,
  }
}
