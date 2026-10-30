import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'

import { usePeepochat } from '@/context/peepochat-context'
import {
  fetchTwitchUser,
  TwitchApiError,
  validateTwitchToken,
} from '@/lib/twitch/twitch-api'
import {
  formatTwitchOAuthError,
  getTwitchClientId,
  isTwitchOAuthConfigured,
  isTwitchOAuthError,
  promptTwitchLogin,
  refreshTwitchToken,
  type TwitchDeviceAuthorization,
} from '@/lib/twitch/twitch-oauth'

const REVALIDATE_MS = 5 * 60 * 1000
const REFRESH_EARLY_SECONDS = 20 * 60

export function useTwitchAuth() {
  const { account, setAccount, isHydrating } = usePeepochat()
  const [isAuthenticating, setIsAuthenticating] = useState(false)
  const [deviceAuth, setDeviceAuth] = useState<TwitchDeviceAuthorization | null>(
    null
  )
  const [error, setError] = useState<string | null>(null)
  const revalidateTimer = useRef<ReturnType<typeof setInterval> | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const signOut = useCallback(async () => {
    setError(null)
    await setAccount(null)
  }, [setAccount])

  const cancelSignIn = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    setDeviceAuth(null)
    setIsAuthenticating(false)
  }, [])

  const accountRef = useRef(account)
  useEffect(() => {
    accountRef.current = account
  }, [account])

  /** Swap in a fresh token. Returns false if Twitch refused the refresh. */
  const refresh = useCallback(async () => {
    const current = accountRef.current
    if (!current?.refreshToken) return false
    const result = await refreshTwitchToken(current.refreshToken)
    if (!result) return false
    await setAccount({
      ...current,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
    })
    return true
  }, [setAccount])

  const revalidate = useCallback(async () => {
    const current = accountRef.current
    if (!current?.accessToken) return

    try {
      const validated = await validateTwitchToken(current.accessToken)
      if (validated.expiresIn > 0 && validated.expiresIn < REFRESH_EARLY_SECONDS) {
        await refresh()
      }
    } catch (err) {
      if (
        err instanceof TwitchApiError &&
        (err.status === 401 || err.status === 403)
      ) {
        if (await refresh()) return
        setError('Your Twitch session expired. Please sign in again.')
        await setAccount(null)
      }
    }
  }, [refresh, setAccount])

  const hasAccount = Boolean(account?.accessToken)

  useEffect(() => {
    if (!hasAccount) return

    // revalidate only sets state after awaiting Twitch, never synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void revalidate()
    revalidateTimer.current = setInterval(() => {
      void revalidate()
    }, REVALIDATE_MS)
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void revalidate()
    })

    return () => {
      subscription.remove()
      if (revalidateTimer.current) {
        clearInterval(revalidateTimer.current)
        revalidateTimer.current = null
      }
    }
  }, [hasAccount, revalidate])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
    }
  }, [])

  const signIn = useCallback(async () => {
    setError(null)
    setDeviceAuth(null)

    if (!isTwitchOAuthConfigured()) {
      setError(
        'Twitch Client ID is not configured. Set EXPO_PUBLIC_TWITCH_CLIENT_ID.'
      )
      return
    }

    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setIsAuthenticating(true)
    try {
      const result = await promptTwitchLogin({
        signal: controller.signal,
        onDeviceAuthorization: (authorization) => {
          setDeviceAuth(authorization)
        },
      })

      if (controller.signal.aborted) {
        return
      }

      if (isTwitchOAuthError(result)) {
        if (result.error !== 'cancelled') {
          setError(formatTwitchOAuthError(result))
        }
        return
      }

      const validated = await validateTwitchToken(result.accessToken)
      const clientId = validated.clientId || getTwitchClientId()
      const user = await fetchTwitchUser(result.accessToken, clientId)

      await setAccount({
        id: user.id,
        login: user.login,
        displayName: user.displayName,
        profileImageUrl: user.profileImageUrl,
        bannerImageUrl: user.bannerImageUrl,
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
        clientId,
        scopes: result.scope.length > 0 ? result.scope : validated.scopes,
      })
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(
          err instanceof Error
            ? err.message
            : 'Twitch login failed unexpectedly.'
        )
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
      }
      setDeviceAuth(null)
      setIsAuthenticating(false)
    }
  }, [setAccount])

  return {
    account,
    isHydrating,
    isAuthenticating,
    deviceAuth,
    isSignedIn: Boolean(account?.accessToken),
    error,
    signIn,
    cancelSignIn,
    signOut,
    clearError: () => setError(null),
  }
}
