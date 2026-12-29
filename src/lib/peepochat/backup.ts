import Constants from 'expo-constants'

import {
  createDefaultConfig,
  normalizeConfig,
  parseAppConfig,
  type AppConfig,
  type TwitchChannel,
} from '@/lib/peepochat/config'
import { pairsFromPeepochat, peepochatSplits, type PeepochatSplit } from '@/lib/peepochat/splits'
import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'

const PEEPOCHAT_SCHEMA_VERSION = 1
const SPLIT_PREFIX = 'split:'
const CHANNEL_PREFIX = 'channel:'

type Json = Record<string, unknown>

export type BackupSummary = {
  source: 'pocket' | 'peepochat'
  appVersion: string | null
  exportedAt: string | null
  accountLogin: string | null
  channelCount: number
  pingRuleCount: number
  nicknameCount: number
}

export type ParsedBackup = {
  config: AppConfig
  hasAppearance: boolean
  summary: BackupSummary
}

function isRecord(value: unknown): value is Json {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function pocketVersion() {
  return Constants.expoConfig?.version ?? '0.0.0'
}

function collectExtras(raw: Json, known: Json): Json {
  const extras: Json = {}
  for (const [key, value] of Object.entries(raw)) {
    if (!(key in known)) {
      extras[key] = value
      continue
    }
    const knownValue = known[key]
    if (isRecord(value) && isRecord(knownValue)) {
      const nested = collectExtras(value, knownValue)
      if (Object.keys(nested).length > 0) extras[key] = nested
    }
  }
  return extras
}

function mergeExtras(extras: Json, known: Json): Json {
  const merged: Json = { ...extras }
  for (const [key, value] of Object.entries(known)) {
    const extra = merged[key]
    merged[key] = isRecord(extra) && isRecord(value) ? mergeExtras(extra, value) : value
  }
  return merged
}

/**
 * Pocket only shows splits with two channels. Larger ones from Peepochat are
 * kept as they were, minus any channels that have since been removed or put in
 * another split.
 */
function exportLayout(saved: unknown, twitch: AppConfig['twitch']): Json {
  const layout = isRecord(saved) ? saved : {}
  const savedSplits = peepochatSplits(saved)
  const available = new Set(twitch.channels.map((channel) => channel.login))

  const splits: PeepochatSplit[] = twitch.splits.map(({ id, channels }) => {
    for (const login of channels) available.delete(login)
    const original = savedSplits.find((split) => split.id === id)
    const next: PeepochatSplit = { ...original, id, channels: [...channels] }
    if (original?.channels[0] !== channels[0]) delete next.layout
    return next
  })
  for (const split of savedSplits) {
    if (split.channels.length === 2) continue
    const channels = split.channels.filter((login) => available.has(login))
    if (channels.length < 2) continue
    for (const login of channels) available.delete(login)
    splits.push({ ...split, channels })
  }

  const splitByLogin = new Map(
    splits.flatMap((split) => split.channels.map((login) => [login, split] as const)),
  )
  const sidebarOrder = [
    ...new Set(
      twitch.channels.map(({ login }) => {
        const split = splitByLogin.get(login)
        return split ? SPLIT_PREFIX + split.id : CHANNEL_PREFIX + login
      }),
    ),
  ]

  return {
    ...layout,
    activeSplitId: splitByLogin.get(twitch.activeChannelLogin)?.id ?? null,
    splits,
    sidebarOrder,
  }
}

export function createBackup(config: AppConfig): string {
  const { peepochatExtras, twitch, ...settings } = normalizeConfig(config)
  // Tokens never leave the device; Peepochat asks the user to sign in again.
  const account = twitch.account
    ? {
        id: twitch.account.id,
        login: twitch.account.login,
        displayName: twitch.account.displayName,
        profileImageUrl: twitch.account.profileImageUrl,
        bannerImageUrl: twitch.account.bannerImageUrl,
        scopes: twitch.account.scopes,
      }
    : null

  const known: Json = {
    ...settings,
    schemaVersion: PEEPOCHAT_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    twitch: {
      account,
      activeChannelLogin: twitch.activeChannelLogin,
      channels: twitch.channels.map((channel) => ({
        login: channel.login,
        displayName: channel.displayName,
        profileImageUrl: channel.profileImageUrl,
        unreadIndicatorEnabled: channel.unreadIndicators ?? null,
        liveNotificationsEnabled: channel.liveNotifications ?? null,
      })),
    },
    layout: exportLayout(peepochatExtras.layout, twitch),
  }

  return JSON.stringify(
    {
      app: 'peepochat',
      client: 'pocket',
      appVersion: `${pocketVersion()} (Pocket)`,
      exportedAt: new Date().toISOString(),
      schemaVersion: PEEPOCHAT_SCHEMA_VERSION,
      data: mergeExtras(peepochatExtras, known),
    },
    null,
    2,
  )
}

export function backupFileName(date = new Date()) {
  return `peepochat-pocket-backup-${date.toISOString().slice(0, 10)}.json`
}

function importChannels(rawChannels: unknown, layout: unknown): unknown[] {
  if (!Array.isArray(rawChannels)) return []
  const byLogin = new Map<string, Json>()
  for (const entry of rawChannels) {
    if (!isRecord(entry) || typeof entry.login !== 'string') continue
    const login = normalizeChannelLogin(entry.login)
    if (!login || byLogin.has(login)) continue
    const unread = entry.unreadIndicatorEnabled ?? entry.unreadIndicators
    const live = entry.liveNotificationsEnabled ?? entry.liveNotifications
    byLogin.set(login, {
      login,
      displayName: entry.displayName,
      profileImageUrl: entry.profileImageUrl,
      unreadIndicators: typeof unread === 'boolean' ? unread : undefined,
      liveNotifications: typeof live === 'boolean' ? live : undefined,
    } satisfies Record<keyof TwitchChannel, unknown>)
  }

  const ordered: Json[] = []
  const take = (login: unknown) => {
    if (typeof login !== 'string') return
    const key = normalizeChannelLogin(login)
    const channel = byLogin.get(key)
    if (!channel) return
    ordered.push(channel)
    byLogin.delete(key)
  }

  if (isRecord(layout) && Array.isArray(layout.sidebarOrder)) {
    const splits = new Map(peepochatSplits(layout).map((split) => [split.id, split]))
    for (const key of layout.sidebarOrder) {
      if (typeof key !== 'string') continue
      if (key.startsWith(CHANNEL_PREFIX)) {
        take(key.slice(CHANNEL_PREFIX.length))
      } else if (key.startsWith(SPLIT_PREFIX)) {
        splits.get(key.slice(SPLIT_PREFIX.length))?.channels.forEach(take)
      }
    }
  }

  return [...ordered, ...byLogin.values()]
}

export function parseBackup(payload: string): ParsedBackup {
  let parsed: unknown
  try {
    parsed = JSON.parse(payload)
  } catch {
    throw new Error("This file isn't a valid backup.")
  }
  if (!isRecord(parsed)) throw new Error("This file isn't a valid backup.")

  const isEnvelope = parsed.app === 'peepochat' && isRecord(parsed.data)
  const data = isEnvelope ? (parsed.data as Json) : parsed
  if (!isRecord(data.twitch) && !isRecord(data.chat)) {
    throw new Error("This file doesn't look like a Peepochat backup.")
  }

  const twitch = isRecord(data.twitch) ? data.twitch : {}
  const config = parseAppConfig({
    ...data,
    twitch: {
      // Only the profile is kept; a token in a file is never trusted.
      account: isRecord(twitch.account)
        ? { ...twitch.account, accessToken: '', clientId: '' }
        : null,
      activeChannelLogin: twitch.activeChannelLogin,
      channels: importChannels(twitch.channels, data.layout),
      splits: pairsFromPeepochat(data.layout),
    },
  })

  const { twitch: _twitch, peepochatExtras: _extras, ...known } = createDefaultConfig()
  const { twitch: _rawTwitch, peepochatExtras: _rawExtras, ...rest } = data
  config.peepochatExtras = collectExtras(rest, known)

  const source = parsed.client === 'pocket' ? 'pocket' : 'peepochat'
  return {
    config,
    hasAppearance: isRecord(data.appearance),
    summary: {
      source,
      appVersion: isEnvelope && typeof parsed.appVersion === 'string' ? parsed.appVersion : null,
      exportedAt: isEnvelope && typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null,
      accountLogin: config.twitch.account?.login ?? null,
      channelCount: config.twitch.channels.length,
      pingRuleCount: config.highlights.pings.length,
      nicknameCount: config.nicknames.entries.length,
    },
  }
}

export function applyBackup(current: AppConfig, backup: ParsedBackup): AppConfig {
  const chat =
    backup.summary.source === 'peepochat'
      ? { ...backup.config.chat, swipeLeftAction: current.chat.swipeLeftAction }
      : backup.config.chat
  return normalizeConfig({
    ...backup.config,
    chat,
    twitch: { ...backup.config.twitch, account: current.twitch.account },
    appearance: backup.hasAppearance ? backup.config.appearance : current.appearance,
    performance: current.performance,
  })
}
