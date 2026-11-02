import { useEffect, useSyncExternalStore } from 'react'

import type { TwitchAccount } from '@/lib/peepochat/config'
import { fetchTwitchUsersByLogin } from '@/lib/twitch/twitch-api'

/** Profile pictures by login for this session. Null means the user has none (or is gone). */
const avatars = new Map<string, string | null>()
const inFlight = new Set<string>()
const listeners = new Set<() => void>()
let version = 0

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Fetches pictures for logins we haven't looked up yet, 100 at a time. */
export function loadUserAvatars(logins: string[], account: TwitchAccount | null) {
  if (!account?.accessToken) return
  const missing = [...new Set(logins.map((login) => login.toLowerCase()))].filter(
    (login) => login && !avatars.has(login) && !inFlight.has(login)
  )
  for (let start = 0; start < missing.length; start += 100) {
    const batch = missing.slice(start, start + 100)
    for (const login of batch) inFlight.add(login)
    void fetchTwitchUsersByLogin(batch, account.accessToken, account.clientId)
      .then((users) => {
        for (const login of batch) avatars.set(login, null)
        for (const user of users) avatars.set(user.login.toLowerCase(), user.profileImageUrl || null)
        version += 1
        for (const listener of listeners) listener()
      })
      .catch(() => {})
      .finally(() => {
        for (const login of batch) inFlight.delete(login)
      })
  }
}

/** Re-renders when new pictures arrive; read them with `getUserAvatar`. */
export function useUserAvatars(logins: string[], account: TwitchAccount | null) {
  const key = logins.join(',')
  useEffect(() => {
    loadUserAvatars(key ? key.split(',') : [], account)
  }, [account, key])
  return useSyncExternalStore(subscribe, () => version)
}

export function getUserAvatar(login: string) {
  return avatars.get(login.toLowerCase()) ?? null
}
