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
  /** The saved token predates the follows scope; signing in again fixes it. */
  missingScope: boolean
}

type Cache = { accountId: string; rows: FollowedChannelRow[]; fetchedAt: number }

let cache: Cache | null = null
// Avatars barely change, so keep them for the whole session.
const avatars = new Map<string, string>()

// Same order as Peepochat: live first by viewers, then offline A to Z.
function compareRows(left: FollowedChannelRow, right: FollowedChannelRow) {
  if (Boolean(left.live) !== Boolean(right.live)) return left.live ? -1 : 1
  if (left.live && right.live && left.live.viewerCount !== right.live.viewerCount) {
    return right.live.viewerCount - left.live.viewerCount
  }
  return left.displayName.localeCompare(right.displayName, undefined, { sensitivity: 'base' })
}

async function loadAvatars(logins: string[], account: TwitchAccount) {
  const missing = logins.filter((login) => !avatars.has(login))
  for (let index = 0; index < missing.length; index += 100) {
    const users = await fetchTwitchUsersByLogin(
      missing.slice(index, index + 100),
      account.accessToken,
      account.clientId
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

/** What to show the moment the list opens, before any fetch settles. */
function openingState(account: TwitchAccount): FollowedChannelsState {
  if (!account.scopes.includes(FOLLOWS_SCOPE)) return { ...IDLE, missingScope: true }
  const cached = cachedFor(account)
  return { ...IDLE, rows: cached?.rows ?? [], loading: !isFresh(cached) }
}

export function useFollowedChannels(account: TwitchAccount | null, enabled: boolean) {
  const accountId = account?.id ?? null
  const fresh = cache && cache.accountId === accountId ? cache : null
  const [state, setState] = useState<FollowedChannelsState>(() =>
    fresh ? { ...IDLE, rows: fresh.rows } : IDLE
  )

  const [request, setRequest] = useState({ account, enabled })

  // Reset during render when the list opens or the account changes, so the
  // first frame already shows cached rows or the spinner.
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

        // Live channels first so the top of the list fills in quickly.
        // The list is already shown, so a failed avatar lookup isn't an error.
        try {
          await loadAvatars(rows.filter((row) => row.live).map((row) => row.login), account)
          if (cancelled) return
          setState({ ...IDLE, rows: withAvatars(rows) })
          await loadAvatars(rows.map((row) => row.login), account)
        } catch {
          // Keep whatever avatars loaded.
        }
        const complete = withAvatars(rows)
        cache = { accountId: account.id, rows: complete, fetchedAt }
        if (!cancelled) setState({ ...IDLE, rows: complete })
      } catch (error) {
        if (cancelled) return
        const missingScope = error instanceof TwitchApiError && (error.status === 401 || error.status === 403)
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
