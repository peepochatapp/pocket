import Constants from 'expo-constants'

import {
  createDefaultConfig,
  normalizeConfig,
  parseAppConfig,
  type AppConfig,
  type TwitchChannel,
} from '@/lib/peepochat/config'
import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'

/**
 * Backups use Peepochat's envelope and config shape, so a file exported from
 * either client restores in the other. Each side keeps the settings it knows,
 * fills missing ones with defaults, and ignores the rest. Pocket also holds on
 * to Peepochat-only settings (splits, player, sounds) and writes them back on
 * export, so a round trip through the phone doesn't lose them.
 */

/** Peepochat's schema version; its importer expects it on every backup. */
const PEEPOCHAT_SCHEMA_VERSION = 1
const SPLIT_PREFIX = 'split:'
const CHANNEL_PREFIX = 'channel:'

type Json = Record<string, unknown>

export type BackupSummary = {
  /** Which client wrote the file. */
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
  /** False for Peepochat backups, which don't carry Pocket's appearance settings. */
  hasAppearance: boolean
  summary: BackupSummary
}

function isRecord(value: unknown): value is Json {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function pocketVersion() {
  return Constants.expoConfig?.version ?? '0.0.0'
}

/** Keys in `raw` that `known` doesn't have, at any depth of nested objects. */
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

/** `known` wins; `extras` fills in everything it doesn't cover. */
function mergeExtras(extras: Json, known: Json): Json {
  const merged: Json = { ...extras }
  for (const [key, value] of Object.entries(known)) {
    const extra = merged[key]
    merged[key] = isRecord(extra) && isRecord(value) ? mergeExtras(extra, value) : value
  }
  return merged
}

// ---------- export ----------

/**
 * Peepochat's sidebar order mixes channels and splits. Keep its split slots
 * where they were and fill the channel slots in Pocket's order.
 */
function exportLayout(saved: unknown, logins: string[]): Json {
  const layout = isRecord(saved) ? saved : {}
  const present = new Set(logins)

  const splits = (Array.isArray(layout.splits) ? layout.splits : []).flatMap((split) => {
    if (!isRecord(split) || typeof split.id !== 'string' || !Array.isArray(split.channels)) return []
    const channels = split.channels.filter(
      (login): login is string => typeof login === 'string' && present.has(normalizeChannelLogin(login))
    )
    return channels.length >= 2 ? [{ ...split, id: split.id, channels }] : []
  })

  const inSplits = new Set(splits.flatMap((split) => split.channels.map(normalizeChannelLogin)))
  const channelKeys = logins.filter((login) => !inSplits.has(login)).map((login) => CHANNEL_PREFIX + login)
  const splitKeys = new Set(splits.map((split) => SPLIT_PREFIX + split.id))

  const order: string[] = []
  for (const key of Array.isArray(layout.sidebarOrder) ? layout.sidebarOrder : []) {
    if (typeof key !== 'string') continue
    if (key.startsWith(SPLIT_PREFIX) && splitKeys.delete(key)) {
      order.push(key)
    } else if (key.startsWith(CHANNEL_PREFIX) && channelKeys.length > 0) {
      order.push(channelKeys.shift()!)
    }
  }
  order.push(...channelKeys, ...splitKeys)

  const activeSplitId = splits.some((split) => split.id === layout.activeSplitId)
    ? layout.activeSplitId
    : null

  return { ...layout, activeSplitId, splits, sidebarOrder: order }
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
    layout: exportLayout(
      peepochatExtras.layout,
      twitch.channels.map((channel) => channel.login)
    ),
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
    2
  )
}

export function backupFileName(date = new Date()) {
  return `peepochat-pocket-backup-${date.toISOString().slice(0, 10)}.json`
}

// ---------- import ----------

/**
 * Peepochat lists channels in `twitch.channels` and orders them (and splits)
 * in `layout.sidebarOrder`. Pocket has no splits, so a split's channels take
 * its place in the list.
 */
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
    const splits = new Map(
      (Array.isArray(layout.splits) ? layout.splits : [])
        .filter(isRecord)
        .map((split) => [split.id, split] as const)
    )
    for (const key of layout.sidebarOrder) {
      if (typeof key !== 'string') continue
      if (key.startsWith(CHANNEL_PREFIX)) {
        take(key.slice(CHANNEL_PREFIX.length))
      } else if (key.startsWith(SPLIT_PREFIX)) {
        const split = splits.get(key.slice(SPLIT_PREFIX.length))
        if (split && Array.isArray(split.channels)) split.channels.forEach(take)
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
      account: isRecord(twitch.account) ? { ...twitch.account, accessToken: '', clientId: '' } : null,
      activeChannelLogin: twitch.activeChannelLogin,
      channels: importChannels(twitch.channels, data.layout),
    },
  })

  // Everything Pocket didn't recognise rides along for the next export.
  // `twitch` is rebuilt from the channel list, so it isn't carried over.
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

/**
 * Replace settings and channels with the backup's. The current sign-in is
 * kept: backups never carry tokens, and Pocket can't run signed out.
 */
export function applyBackup(current: AppConfig, backup: ParsedBackup): AppConfig {
  return normalizeConfig({
    ...backup.config,
    twitch: { ...backup.config.twitch, account: current.twitch.account },
    appearance: backup.hasAppearance ? backup.config.appearance : current.appearance,
    performance: current.performance,
  })
}
