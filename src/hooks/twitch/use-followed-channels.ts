import { useEffect, useState } from 'react'

import type { TwitchAccount } from '@/lib/peepochat/config'
import {
  fetchFollowedChannels,
  fetchFollowedStreams,
  fetchTwitchUsersByLogin,
  TwitchApiError,
  type TwitchLiveStream,
} from '@/lib/twitch/twitch-api'

export const FOLLOWS_SCOPE = 'user:read:follows'
const CACHE_TTL_MS = 60_000

export type FollowedChannelRow = {
  login: string
  displayName: string
  profileImageUrl: string | null
  live: TwitchLiveStream | null
}

export type FollowedChannelsState = {
  rows: FollowedChannelRow[]
  loading: boolean
  error: string | null
  missingScope: boolean
}

type Cache = { accountId: string; rows: FollowedChannelRow[]; fetchedAt: number }

let cache: Cache | null = null
const avatars = new Map<string, string>()

const nameCollator = new Intl.Collator(undefined, { sensitivity: 'base' })

function compareRows(left: FollowedChannelRow, right: FollowedChannelRow) {
  if (Boolean(left.live) !== Boolean(right.live)) return left.live ? -1 : 1
  if (left.live && right.live && left.live.viewerCount !== right.live.viewerCount) {
    return right.live.viewerCount - left.live.viewerCount
  }
  return nameCollator.compare(left.displayName, right.displayName)
}

async function loadAvatars(logins: string[], account: TwitchAccount) {
  const missing = logins.filter((login) => !avatars.has(login))
  for (let index = 0; index < missing.length; index += 100) {
    const users = await fetchTwitchUsersByLogin(
      missing.slice(index, index + 100),
      account.accessToken,
      account.clientId,
    )
    for (const user of users) avatars.set(user.login, user.profileImageUrl)
  }
}

function withAvatars(rows: FollowedChannelRow[]) {
  return rows.map((row) => ({ ...row, profileImageUrl: avatars.get(row.login) ?? null }))
}

const IDLE: FollowedChannelsState = { rows: [], loading: false, error: null, missingScope: false }

function cachedFor(account: TwitchAccount) {
  return cache && cache.accountId === account.id ? cache : null
}

function isFresh(cached: Cache | null) {
  return cached !== null && Date.now() - cached.fetchedAt < CACHE_TTL_MS
}

function openingState(account: TwitchAccount): FollowedChannelsState {
  if (!account.scopes.includes(FOLLOWS_SCOPE)) return { ...IDLE, missingScope: true }
  const cached = cachedFor(account)
  return { ...IDLE, rows: cached?.rows ?? [], loading: !isFresh(cached) }
}

export function useFollowedChannels(account: TwitchAccount | null, enabled: boolean) {
  const accountId = account?.id ?? null
  const fresh = cache && cache.accountId === accountId ? cache : null
  const [state, setState] = useState<FollowedChannelsState>(() =>
    fresh ? { ...IDLE, rows: fresh.rows } : IDLE,
  )

  const [request, setRequest] = useState({ account, enabled })

  if (request.account !== account || request.enabled !== enabled) {
    setRequest({ account, enabled })
    if (enabled && account) setState(openingState(account))
  }

  useEffect(() => {
    if (!enabled || !account || !account.scopes.includes(FOLLOWS_SCOPE)) return
    if (isFresh(cachedFor(account))) return

    let cancelled = false

    void (async () => {
      try {
        const [channels, streams] = await Promise.all([
          fetchFollowedChannels(account.id, account.accessToken, account.clientId),
          fetchFollowedStreams(account.id, account.accessToken, account.clientId),
        ])
        const liveByLogin = new Map(streams.map((stream) => [stream.login, stream]))
        const rows = channels
          .map((channel) => ({
            login: channel.login,
            displayName: channel.displayName || channel.login,
            profileImageUrl: avatars.get(channel.login) ?? null,
            live: liveByLogin.get(channel.login) ?? null,
          }))
          .sort(compareRows)

        const fetchedAt = Date.now()
        cache = { accountId: account.id, rows, fetchedAt }
        if (cancelled) return
        setState({ ...IDLE, rows })

        try {
          await loadAvatars(
            rows.filter((row) => row.live).map((row) => row.login),
            account,
          )
          if (cancelled) return
          setState({ ...IDLE, rows: withAvatars(rows) })
          await loadAvatars(
            rows.map((row) => row.login),
            account,
          )
        } catch {}
        const complete = withAvatars(rows)
        cache = { accountId: account.id, rows: complete, fetchedAt }
        if (!cancelled) setState({ ...IDLE, rows: complete })
      } catch (error) {
        if (cancelled) return
        const missingScope =
          error instanceof TwitchApiError && (error.status === 401 || error.status === 403)
        setState((prev) => ({
          ...prev,
          loading: false,
          missingScope,
          error: missingScope ? null : 'Could not load the channels you follow.',
        }))
      }
    })()

    return () => {
      cancelled = true
    }
  }, [account, enabled])

  return state
}
