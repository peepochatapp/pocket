import { useEffect, useSyncExternalStore } from 'react'

import type { TwitchAccount } from '@/lib/peepochat/config'
import { fetchTwitchUsersByLogin } from '@/lib/twitch/twitch-api'

/** Retry users Twitch didn't return (renamed, banned, a blip) after this long. */
const MISSING_TTL_MS = 10 * 60_000
/** After a failed request, wait this long before asking again. */
const FAILURE_COOLDOWN_MS = 30_000

/** Profile pictures by login for this session. Null means the user has none (or is gone). */
const avatars = new Map<string, string | null>()
/** When each null entry in `avatars` may be looked up again. */
const missingUntil = new Map<string, number>()
const inFlight = new Set<string>()
let pausedUntil = 0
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
  const now = Date.now()
  if (now < pausedUntil) return
  const known = (login: string) => avatars.has(login) && (missingUntil.get(login) ?? Infinity) > now
  const missing = [...new Set(logins.map((login) => login.toLowerCase()))].filter(
    (login) => login && !known(login) && !inFlight.has(login)
  )
  for (let start = 0; start < missing.length; start += 100) {
    const batch = missing.slice(start, start + 100)
    for (const login of batch) inFlight.add(login)
    void fetchTwitchUsersByLogin(batch, account.accessToken, account.clientId)
      .then((users) => {
        const found = new Set<string>()
        for (const user of users) {
          const login = user.login.toLowerCase()
          found.add(login)
          avatars.set(login, user.profileImageUrl || null)
          missingUntil.delete(login)
        }
        const retryAt = Date.now() + MISSING_TTL_MS
        for (const login of batch) {
          if (found.has(login)) continue
          avatars.set(login, null)
          missingUntil.set(login, retryAt)
        }
        version += 1
        for (const listener of listeners) listener()
      })
      .catch(() => {
        // Don't retry on every render while offline or rate limited.
        pausedUntil = Date.now() + FAILURE_COOLDOWN_MS
      })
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
