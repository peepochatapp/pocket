import * as WebBrowser from 'expo-web-browser'
import * as Linking from 'expo-linking'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, Platform } from 'react-native'

import { usePeepochat } from '@/context/peepochat-context'
import { fetchTwitchUser, validateTwitchToken } from '@/lib/twitch/twitch-api'
import {
  consumeTwitchOAuthCallback,
  formatTwitchOAuthError,
  isTwitchOAuthError,
  openTwitchLogin,
  TWITCH_CLIENT_ID,
} from '@/lib/twitch/twitch-oauth'

// How long to wait for the callback link after Pocket comes back to the
// foreground before deciding the browser was closed without finishing.
const RETURN_GRACE_MS = 1500

export type TwitchSignInStatus = 'idle' | 'waiting' | 'finishing'

export function useTwitchSignIn() {
  const { setAccount } = usePeepochat()
  const [status, setStatus] = useState<TwitchSignInStatus>('idle')
  const [error, setError] = useState<string | null>(null)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const finish = useCallback(
    async (url: string) => {
      const result = await consumeTwitchOAuthCallback(url)
      if (!result || !mounted.current) return

      // iOS keeps the browser sheet open; Android's tab closes on its own
      // (and dismissBrowser doesn't return a promise there).
      if (Platform.OS === 'ios') {
        void WebBrowser.dismissBrowser().catch(() => {})
      }

      if (isTwitchOAuthError(result)) {
        setStatus('idle')
        if (result.error !== 'cancelled') setError(formatTwitchOAuthError(result))
        return
      }

      setStatus('finishing')
      setError(null)
      try {
        const validated = await validateTwitchToken(result.accessToken)
        if (validated.clientId !== TWITCH_CLIENT_ID) {
          throw new Error('This token was issued for a different Twitch application.')
        }
        const user = await fetchTwitchUser(result.accessToken, validated.clientId)
        // Signing in swaps this screen out, so there's no state to reset after.
        await setAccount({
          id: user.id,
          login: user.login,
          displayName: user.displayName,
          profileImageUrl: user.profileImageUrl,
          bannerImageUrl: user.bannerImageUrl,
          accessToken: result.accessToken,
          clientId: validated.clientId,
          scopes: validated.scopes,
        })
      } catch (err) {
        if (!mounted.current) return
        setStatus('idle')
        setError(err instanceof Error ? err.message : 'Twitch login failed unexpectedly.')
      }
    },
    [setAccount]
  )

  // Warm starts arrive as link events; if Android killed Pocket while the
  // browser was open, the callback is the URL the app was launched with.
  useEffect(() => {
    void Linking.getInitialURL().then((url) => {
      if (url) void finish(url)
    })
    const subscription = Linking.addEventListener('url', ({ url }) => {
      void finish(url)
    })
    return () => subscription.remove()
  }, [finish])

  useEffect(() => {
    if (status !== 'waiting') return
    let timer: ReturnType<typeof setTimeout> | undefined
    const subscription = AppState.addEventListener('change', (state) => {
      clearTimeout(timer)
      if (state !== 'active') return
      timer = setTimeout(() => {
        setStatus((current) => (current === 'waiting' ? 'idle' : current))
      }, RETURN_GRACE_MS)
    })
    return () => {
      subscription.remove()
      clearTimeout(timer)
    }
  }, [status])

  const signIn = useCallback(async () => {
    setError(null)
    setStatus('waiting')
    try {
      await openTwitchLogin()
    } catch (err) {
      setStatus('idle')
      setError(err instanceof Error ? err.message : 'Could not open Twitch in your browser.')
    }
  }, [])

  return { status, error, signIn }
}
