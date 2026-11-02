import { useCallback, useEffect, useState } from 'react'

import { usePeepochat } from '@/context/peepochat-context'
import type { UserCardTarget } from '@/lib/chat/user-card'
import type { TwitchAccount } from '@/lib/peepochat/config'
import { fetchIvrModVip, fetchIvrSubage, fetchIvrUser, type IvrSubage } from '@/lib/twitch/ivr'
import {
  fetchTwitchUsersById,
  fetchTwitchUsersByLogin,
  type TwitchUser,
} from '@/lib/twitch/twitch-api'

const PROFILE_TTL_MS = 10 * 60 * 1000
const MAX_CACHED_PROFILES = 100
const profileCache = new Map<string, { at: number; profile: TwitchUser }>()

async function loadProfile(target: UserCardTarget, account: TwitchAccount, fresh: boolean) {
  const cached = profileCache.get(target.login)
  if (!fresh && cached && Date.now() - cached.at < PROFILE_TTL_MS) return cached.profile

  const users = target.userId
    ? await fetchTwitchUsersById([target.userId], account.accessToken, account.clientId)
    : await fetchTwitchUsersByLogin([target.login], account.accessToken, account.clientId)
  const profile = users[0]
  if (!profile) throw new Error('This user no longer exists on Twitch.')

  profileCache.delete(target.login)
  profileCache.set(target.login, { at: Date.now(), profile })
  if (profileCache.size > MAX_CACHED_PROFILES) {
    const oldest = profileCache.keys().next().value
    if (oldest !== undefined) profileCache.delete(oldest)
  }
  return profile
}

export type UserCardData = {
  profile: TwitchUser | null
  profileError: string | null
  bannerUrl: string | null
  /** undefined while loading, null when the user has never subscribed. */
  subage: IvrSubage | null | undefined
  subageFailed: boolean
  /** The target's roles in the channel, per IVR. Null until loaded. */
  roles: { isModerator: boolean; isVip: boolean } | null
}

const EMPTY: UserCardData = {
  profile: null,
  profileError: null,
  bannerUrl: null,
  subage: undefined,
  subageFailed: false,
  roles: null,
}

/** Loads everything a user card shows. Pass null while the card is closed. */
export function useUserCard(target: UserCardTarget | null, channelLogin: string) {
  const { account } = usePeepochat()
  // Reloads bypass caches, but only for the user that was reloaded.
  const [reloaded, setReloaded] = useState<{ identity: string | null; count: number }>({ identity: null, count: 0 })
  const identity = target ? `${channelLogin}:${target.login}` : null
  const [state, setState] = useState<UserCardData & { identity: string | null }>({
    ...EMPTY,
    identity: null,
  })

  useEffect(() => {
    if (!target || !identity) return
    let cancelled = false
    // A reload keeps the old values on screen until fresh ones arrive.
    const update = (patch: Partial<UserCardData>) => {
      if (cancelled) return
      setState((previous) =>
        previous.identity === identity
          ? { ...previous, ...patch }
          : { ...EMPTY, identity, ...patch }
      )
    }
    const fresh = reloaded.identity === identity

    if (account) {
      loadProfile(target, account, fresh).then(
        (profile) => update({ profile, profileError: null }),
        (error: unknown) =>
          update({ profileError: error instanceof Error ? error.message : 'Could not load this user.' })
      )
    } else {
      update({ profileError: 'Sign in with Twitch to see user details.' })
    }

    fetchIvrUser(target.login)
      .then((user) => update({ bannerUrl: user?.banner || null }))
      .catch(() => {})

    fetchIvrSubage(target.login, channelLogin).then(
      (subage) => update({ subage, subageFailed: false }),
      () => update({ subage: null, subageFailed: true })
    )

    fetchIvrModVip(channelLogin, fresh)
      .then(({ mods, vips }) => {
        const matches = (entry: { id: string; login: string }) =>
          entry.login.toLowerCase() === target.login ||
          (target.userId !== null && entry.id === target.userId)
        update({ roles: { isModerator: mods.some(matches), isVip: vips.some(matches) } })
      })
      .catch(() => {})

    return () => {
      cancelled = true
    }
    // `target` is identified by `identity`; a new object for the same user shouldn't refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identity, reloaded, account])

  const reload = useCallback(
    () => setReloaded((current) => ({ identity, count: current.count + 1 })),
    [identity]
  )
  const data: UserCardData = state.identity === identity ? state : EMPTY
  return { ...data, reload }
}
