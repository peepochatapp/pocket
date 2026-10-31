import { useCallback, useEffect, useRef } from 'react'
import { Alert, AppState } from 'react-native'

import { usePeepochat } from '@/context/peepochat-context'
import { TwitchApiError, validateTwitchToken } from '@/lib/twitch/twitch-api'

const REVALIDATE_MS = 5 * 60 * 1000

/**
 * Keeps the signed-in session honest. Tokens can't be refreshed (Peepochat's
 * Twitch app uses implicit grant), so an expired token signs the user out.
 */
export function useTwitchAuth() {
  const { account, setAccount } = usePeepochat()

  const signOut = useCallback(async () => {
    await setAccount(null)
  }, [setAccount])

  const accountRef = useRef(account)
  useEffect(() => {
    accountRef.current = account
  }, [account])

  const revalidate = useCallback(async () => {
    const token = accountRef.current?.accessToken
    if (!token) return

    try {
      await validateTwitchToken(token)
    } catch (err) {
      const expired =
        err instanceof TwitchApiError && (err.status === 401 || err.status === 403)
      if (!expired || accountRef.current?.accessToken !== token) return
      await setAccount(null)
      Alert.alert('Signed out', 'Your Twitch session expired. Sign in again to keep chatting.')
    }
  }, [setAccount])

  const hasAccount = Boolean(account?.accessToken)

  useEffect(() => {
    if (!hasAccount) return

    void revalidate()
    const timer = setInterval(() => {
      void revalidate()
    }, REVALIDATE_MS)
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void revalidate()
    })

    return () => {
      subscription.remove()
      clearInterval(timer)
    }
  }, [hasAccount, revalidate])

  return { account, signOut }
}
