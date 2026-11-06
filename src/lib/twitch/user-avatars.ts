import { useEffect, useSyncExternalStore } from 'react'

import type { TwitchAccount } from '@/lib/peepochat/config'
import { fetchTwitchUsersByLogin } from '@/lib/twitch/twitch-api'

const MISSING_TTL_MS = 10 * 60_000
const FAILURE_COOLDOWN_MS = 30_000

const avatars = new Map<string, string | null>()
const missingUntil = new Map<string, number>()
const inFlight = new Map<string, Promise<void>>()
let pausedUntil = 0
const listeners = new Set<() => void>()
let version = 0

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function loadUserAvatars(logins: string[], account: TwitchAccount | null) {
  if (!account?.accessToken) return
  const now = Date.now()
  if (now < pausedUntil) return
  const known = (login: string) => avatars.has(login) && (missingUntil.get(login) ?? Infinity) > now
  const missing = [...new Set(logins.map((login) => login.toLowerCase()))].filter(
    (login) => login && !known(login) && !inFlight.has(login),
  )
  for (let start = 0; start < missing.length; start += 100) {
    const batch = missing.slice(start, start + 100)
    const request: Promise<void> = fetchTwitchUsersByLogin(
      batch,
      account.accessToken,
      account.clientId,
    )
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
        pausedUntil = Date.now() + FAILURE_COOLDOWN_MS
      })
      .finally(() => {
        for (const login of batch) {
          if (inFlight.get(login) === request) inFlight.delete(login)
        }
      })
    for (const login of batch) inFlight.set(login, request)
  }
}

export async function resolveUserAvatar(
  login: string,
  account: TwitchAccount | null,
  timeoutMs: number,
) {
  const key = login.toLowerCase()
  const cached = avatars.get(key)
  if (cached) return cached
  loadUserAvatars([key], account)
  const pending = inFlight.get(key)
  if (pending) {
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
      pending,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs)
      }),
    ])
    clearTimeout(timer)
  }
  return getUserAvatar(key)
}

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
