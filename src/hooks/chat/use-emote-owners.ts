import { useEffect, useState } from 'react'

import { usePeepochat } from '@/context/peepochat-context'
import { fetchTwitchUsersById, TwitchApiError } from '@/lib/twitch/twitch-api'

export type EmoteOwner = { name: string; login: string; avatarUrl: string }

const HELIX_BATCH = 100
// Twitch user ids are numeric. Emotes owned by Twitch itself report "0" or
// "twitch", and one invalid id makes Helix reject the whole batch.
const USER_ID = /^[1-9]\d*$/
// Kept for the session: channel names and avatars rarely change.
const owners = new Map<string, EmoteOwner>()
const pending = new Set<string>()
const listeners = new Set<() => void>()

export function getEmoteOwner(ownerId: string | null | undefined): EmoteOwner | undefined {
  return ownerId ? owners.get(ownerId) : undefined
}

/**
 * Looks up the names and avatars for these Twitch user ids. Returns a number
 * that changes whenever more of them become known, for use as a memo key.
 */
export function useEmoteOwners(ownerIds: readonly string[]): number {
  const { account } = usePeepochat()
  const [version, setVersion] = useState(0)

  useEffect(() => {
    const bump = () => setVersion((count) => count + 1)
    listeners.add(bump)
    return () => {
      listeners.delete(bump)
    }
  }, [])

  const key = ownerIds.join(',')
  useEffect(() => {
    if (!account) return
    const missing = [...new Set(key.split(','))].filter(
      (id) => USER_ID.test(id) && !owners.has(id) && !pending.has(id)
    )
    if (missing.length === 0) return
    for (const id of missing) pending.add(id)

    const load = (batch: string[]) => {
      fetchTwitchUsersById(batch, account.accessToken, account.clientId)
        .then((users) => {
          for (const user of users) {
            owners.set(user.id, {
              name: user.displayName || user.login,
              login: user.login,
              avatarUrl: user.profileImageUrl,
            })
          }
          for (const listener of listeners) listener()
          for (const id of batch) pending.delete(id)
        })
        .catch((error: unknown) => {
          // Helix rejects the whole request (400) over one bad id: halve the
          // batch until the bad one is alone. Other failures, and a lone bad
          // id, keep a generic label and are tried again next time.
          if (batch.length > 1 && error instanceof TwitchApiError && error.status === 400) {
            const half = Math.ceil(batch.length / 2)
            load(batch.slice(0, half))
            load(batch.slice(half))
            return
          }
          if (__DEV__) console.warn('Could not load emote owners', batch, error)
          for (const id of batch) pending.delete(id)
        })
    }
    for (let start = 0; start < missing.length; start += HELIX_BATCH) {
      load(missing.slice(start, start + HELIX_BATCH))
    }
  }, [account, key])

  return version
}
