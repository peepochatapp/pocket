import { Directory, File, Paths } from 'expo-file-system'

import type { TwitchChatMessage, TwitchSystemMessage } from '@/lib/twitch/twitch-chat'

/**
 * Each channel's recent chat, saved on the device so a cold start (Android
 * killed the process, or the app was swiped away) can show chat before any
 * network call. These are messages Pocket received itself; recent-messages is
 * only used to fill gaps on top.
 */

export type CachedItem =
  | { kind: 'chat'; message: TwitchChatMessage; historical: boolean; deleted: boolean }
  | { kind: 'notice'; message: TwitchSystemMessage }

export type ChannelCache = {
  version: typeof CACHE_VERSION
  login: string
  roomId: string | null
  savedAt: number
  /** Oldest first. */
  items: CachedItem[]
}

// 2: chat messages only. Version 1 also saved system notices, which came back as duplicates.
const CACHE_VERSION = 2
// Saved chat older than this isn't worth showing as "where you left off".
const MAX_AGE_MS = 24 * 60 * 60 * 1000

function cacheDirectory() {
  return new Directory(Paths.document, 'chat-cache')
}

function cacheFile(login: string) {
  return new File(cacheDirectory(), `${login}.json`)
}

function isChannelCache(value: unknown): value is ChannelCache {
  if (!value || typeof value !== 'object') return false
  const cache = value as Partial<ChannelCache>
  return cache.version === CACHE_VERSION && typeof cache.login === 'string' && Array.isArray(cache.items)
}

export async function loadChannelCaches(): Promise<ChannelCache[]> {
  try {
    const directory = cacheDirectory()
    if (!directory.exists) return []
    const files = directory.list().filter((entry): entry is File => entry instanceof File && entry.name.endsWith('.json'))
    const caches = await Promise.all(
      files.map(async (file) => {
        try {
          const parsed: unknown = JSON.parse(await file.text())
          if (!isChannelCache(parsed) || Date.now() - parsed.savedAt > MAX_AGE_MS) return null
          return parsed
        } catch {
          return null
        }
      })
    )
    return caches.filter((cache): cache is ChannelCache => cache !== null)
  } catch {
    return []
  }
}

/** Synchronous so it finishes even if the process is about to be killed. */
export function saveChannelCache(cache: Omit<ChannelCache, 'version'>) {
  try {
    const directory = cacheDirectory()
    if (!directory.exists) directory.create({ intermediates: true, idempotent: true })
    const file = cacheFile(cache.login)
    if (!file.exists) file.create()
    file.write(JSON.stringify({ ...cache, version: CACHE_VERSION } satisfies ChannelCache))
  } catch {
    // Saving is best effort; live chat doesn't depend on it.
  }
}

export function deleteChannelCache(login: string) {
  try {
    const file = cacheFile(login)
    if (file.exists) file.delete()
  } catch {
    // Ignore.
  }
}

export function clearChatCache() {
  try {
    const directory = cacheDirectory()
    if (directory.exists) directory.delete()
  } catch {
    // Ignore.
  }
}
