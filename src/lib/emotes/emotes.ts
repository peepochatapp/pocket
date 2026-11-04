import { getJson, HttpError } from '@/lib/net/http'
import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'

export type EmoteProvider = 'twitch' | 'bttv' | 'ffz' | '7tv'

export type EmoteEntry = {
  id: string
  code: string
  provider: EmoteProvider
  url: string
  /** width / height when the provider tells us; otherwise measured on load. */
  aspect?: number
  zeroWidth?: boolean
  /** 7TV only: false while the emote isn't approved for listing on 7tv.app. */
  listed?: boolean
  /** BTTV only: who uploaded the emote, from the channel's emote list. */
  uploader?: { name: string; login: string | null }
  /** Twitch only: the channel the emote belongs to ('0' or empty for Twitch's own). */
  ownerId?: string
  /** Twitch only: Helix `emote_type`, e.g. subscriptions, follower, globals. */
  emoteType?: string
}

export type EmoteCatalog = Map<string, EmoteEntry>

export type ProviderEmotes = Record<Exclude<EmoteProvider, 'twitch'>, EmoteEntry[]>

const FETCH_TIMEOUT_MS = 10_000
// Same order Peepochat uses when the same code exists on several providers.
const PROVIDER_PRIORITY = ['7tv', 'bttv', 'ffz'] as const
const SEVENTV_ZERO_WIDTH_FLAG = 1 << 8
// Legacy BTTV overlay emotes that render on top of the previous emote.
const BTTV_ZERO_WIDTH = new Set([
  'SoSnowy',
  'IceCold',
  'SantaHat',
  'TopHat',
  'ReinDeer',
  'CandyCane',
  'cvMask',
  'cvHazmat',
])

export function twitchEmoteUrl(id: string, animated = true) {
  return `https://static-cdn.jtvnw.net/emoticons/v2/${encodeURIComponent(id)}/${animated ? 'default' : 'static'}/dark/2.0`
}

/** Background-safe JSON GET (see `getJson`). */
export function fetchJson<T>(
  url: string,
  headers?: Record<string, string>,
  timeoutMs = FETCH_TIMEOUT_MS
): Promise<T> {
  return getJson<T>(url, headers, timeoutMs)
}

// ---------- BTTV ----------

type BttvEmote = {
  id: string
  code: string
  imageType?: string
  userId?: string
  user?: { name?: string; displayName?: string }
}

type BttvChannelOwner = { bttvUserId: string; login: string }

function bttvUploader(emote: BttvEmote, channelOwner: BttvChannelOwner | null): EmoteEntry['uploader'] {
  const login = emote.user?.name?.trim().toLowerCase() || null
  const name = emote.user?.displayName?.trim() || login
  if (name) return { name, login }
  if (channelOwner && emote.userId === channelOwner.bttvUserId) {
    return { name: channelOwner.login, login: channelOwner.login }
  }
  return undefined
}

function mapBttv(emote: BttvEmote, channelOwner: BttvChannelOwner | null = null): EmoteEntry {
  const entry: EmoteEntry = {
    id: emote.id,
    code: emote.code,
    provider: 'bttv',
    url: `https://cdn.betterttv.net/emote/${encodeURIComponent(emote.id)}/2x.${emote.imageType ?? 'webp'}`,
    zeroWidth: BTTV_ZERO_WIDTH.has(emote.code),
  }
  const uploader = bttvUploader(emote, channelOwner)
  if (uploader) entry.uploader = uploader
  return entry
}

async function fetchBttvGlobal() {
  const emotes = await fetchJson<BttvEmote[]>(
    'https://api.betterttv.net/3/cached/emotes/global'
  )
  return emotes.map((emote) => mapBttv(emote))
}

async function fetchBttvRoom(roomId: string, channelLogin: string) {
  const payload = await fetchJson<{
    id?: string
    channelEmotes?: BttvEmote[]
    sharedEmotes?: BttvEmote[]
  }>(`https://api.betterttv.net/3/cached/users/twitch/${encodeURIComponent(roomId)}`)
  const login = normalizeChannelLogin(channelLogin)
  const channelOwner = payload.id && login ? { bttvUserId: payload.id, login } : null
  return [...(payload.channelEmotes ?? []), ...(payload.sharedEmotes ?? [])].map((emote) =>
    mapBttv(emote, channelOwner)
  )
}

// ---------- FFZ ----------

type FfzEmote = {
  id: number
  name: string
  width?: number
  height?: number
  urls?: Record<string, string>
  animated?: Record<string, string> | null
}
type FfzSet = { emoticons?: FfzEmote[] }

function mapFfz(emote: FfzEmote): EmoteEntry | null {
  const sources = emote.animated ?? emote.urls ?? {}
  const url = sources['2'] ?? sources['1'] ?? ''
  if (!url) return null
  return {
    id: String(emote.id),
    code: emote.name,
    provider: 'ffz',
    url: url.startsWith('//') ? `https:${url}` : url,
    aspect: emote.width && emote.height ? emote.width / emote.height : undefined,
  }
}

function compact(entries: (EmoteEntry | null)[]) {
  return entries.filter((entry): entry is EmoteEntry => entry !== null)
}

async function fetchFfzGlobal() {
  const payload = await fetchJson<{
    default_sets?: number[]
    sets?: Record<string, FfzSet>
  }>('https://api.frankerfacez.com/v1/set/global')
  const defaults = new Set((payload.default_sets ?? []).map(String))
  return compact(
    Object.entries(payload.sets ?? {})
      .filter(([id]) => defaults.size === 0 || defaults.has(id))
      .flatMap(([, set]) => set.emoticons ?? [])
      .map(mapFfz)
  )
}

async function fetchFfzRoom(roomId: string) {
  const payload = await fetchJson<{ sets?: Record<string, FfzSet> }>(
    `https://api.frankerfacez.com/v1/room/id/${encodeURIComponent(roomId)}`
  )
  return compact(
    Object.values(payload.sets ?? {})
      .flatMap((set) => set.emoticons ?? [])
      .map(mapFfz)
  )
}

// ---------- 7TV ----------

export type SevenTvEmote = {
  id: string
  name: string
  data?: {
    flags?: number
    listed?: boolean
    host?: {
      url?: string
      files?: { name: string; width?: number; height?: number; format?: string }[]
    }
  }
}

type SevenTvEmoteSet = { id?: string; name?: string; emotes?: SevenTvEmote[] }

/** Maps a 7TV emote, from the REST API or an EventAPI push. */
export function mapSevenTv(emote: SevenTvEmote): EmoteEntry | null {
  const host = emote.data?.host
  if (!host?.url) return null
  const files = host.files ?? []
  const file =
    files.find((candidate) => candidate.name === '2x.webp') ??
    files.find((candidate) => candidate.name.startsWith('2x.')) ??
    files[0]
  if (!file) return null
  return {
    id: emote.id,
    code: emote.name,
    provider: '7tv',
    url: `https:${host.url}/${file.name}`,
    aspect: file.width && file.height ? file.width / file.height : undefined,
    zeroWidth: ((emote.data?.flags ?? 0) & SEVENTV_ZERO_WIDTH_FLAG) !== 0,
    listed: emote.data?.listed,
  }
}

async function fetchSevenTvGlobal() {
  const payload = await fetchJson<SevenTvEmoteSet>('https://7tv.io/v3/emote-sets/global')
  return compact((payload.emotes ?? []).map(mapSevenTv))
}

/** Which 7TV emote set and user a Twitch channel uses, for live updates. */
export type SevenTvBinding = {
  emoteSetId: string
  userId: string
  /** Index of the Twitch connection in the 7TV user's connections. */
  connectionIndex: number
}

const sevenTvBindings = new Map<string, SevenTvBinding>()

export function getSevenTvBinding(roomId: string): SevenTvBinding | null {
  return sevenTvBindings.get(roomId) ?? null
}

async function fetchSevenTvRoom(roomId: string) {
  const payload = await fetchJson<{
    emote_set?: SevenTvEmoteSet
    user?: { id?: string; connections?: { platform?: string }[] }
  }>(`https://7tv.io/v3/users/twitch/${encodeURIComponent(roomId)}`)
  const emoteSetId = payload.emote_set?.id?.trim() ?? ''
  const userId = payload.user?.id?.trim() ?? ''
  if (emoteSetId || userId) {
    const connectionIndex = (payload.user?.connections ?? []).findIndex(
      (connection) => connection.platform === 'TWITCH'
    )
    sevenTvBindings.set(roomId, { emoteSetId, userId, connectionIndex: Math.max(connectionIndex, 0) })
  } else {
    sevenTvBindings.delete(roomId)
  }
  return compact((payload.emote_set?.emotes ?? []).map(mapSevenTv))
}

/** The channel's current 7TV emotes, fetched fresh. Also updates its binding. */
export function fetchSevenTvRoomEmotes(roomId: string): Promise<EmoteEntry[]> {
  return fetchSevenTvRoom(roomId)
}

/** A channel switched 7TV emote sets: fetch the new one and remember it. */
export async function fetchSevenTvEmoteSet(
  roomId: string,
  emoteSetId: string
): Promise<{ name: string; emotes: EmoteEntry[] }> {
  const payload = await fetchJson<SevenTvEmoteSet>(
    `https://7tv.io/v3/emote-sets/${encodeURIComponent(emoteSetId)}`
  )
  const binding = sevenTvBindings.get(roomId)
  if (binding) sevenTvBindings.set(roomId, { ...binding, emoteSetId })
  return { name: payload.name?.trim() || 'emote set', emotes: compact((payload.emotes ?? []).map(mapSevenTv)) }
}

// ---------- image size ----------

/**
 * The 1x image instead of the 2x one chat loads: about a quarter of the
 * pixels, so less memory and data, but softer on most phones.
 */
export function smallEmoteUrl(emote: Pick<EmoteEntry, 'provider' | 'url'>): string {
  switch (emote.provider) {
    case 'twitch':
      return emote.url.replace(/\/2\.0$/, '/1.0')
    case '7tv':
    case 'bttv':
      return emote.url.replace(/\/2x\.(\w+)$/, '/1x.$1')
    case 'ffz':
      return emote.url.replace(/\/2(\.\w+)?$/, '/1$1')
  }
}

/** Twitch badges load at 2x; this is the 1x image. Other URLs are returned as they are. */
export function smallBadgeUrl(url: string): string {
  return url.startsWith('https://static-cdn.jtvnw.net/badges/') ? url.replace(/\/2$/, '/1') : url
}

// ---------- loading + caching ----------

type ProviderResult = { entries: EmoteEntry[]; ok: boolean }

/** A 404 means the channel has no account with that provider, which is a real answer. */
async function settle(task: () => Promise<EmoteEntry[]>): Promise<ProviderResult> {
  try {
    return { entries: await task(), ok: true }
  } catch (error) {
    return { entries: [], ok: error instanceof HttpError && error.status === 404 }
  }
}

async function attempt(task: () => Promise<EmoteEntry[]>, fallback: EmoteEntry[] = []): Promise<ProviderResult> {
  try {
    return { entries: await task(), ok: true }
  } catch (error) {
    if (error instanceof HttpError && error.status === 404) return { entries: [], ok: true }
    return { entries: fallback, ok: false }
  }
}

function combine([seventv, bttv, ffz]: ProviderResult[]) {
  return {
    emotes: { '7tv': seventv!.entries, bttv: bttv!.entries, ffz: ffz!.entries } as ProviderEmotes,
    ok: seventv!.ok && bttv!.ok && ffz!.ok,
  }
}

// Cached for the session, but only once every provider answered; a failed load is retried next call.
let globalEmotes: Promise<ProviderEmotes> | null = null
const roomEmotes = new Map<string, Promise<ProviderEmotes>>()

export function loadGlobalEmotes(): Promise<ProviderEmotes> {
  if (globalEmotes) return globalEmotes
  const pending: Promise<ProviderEmotes> = Promise.all([
    settle(fetchSevenTvGlobal),
    settle(fetchBttvGlobal),
    settle(fetchFfzGlobal),
  ]).then((results) => {
    const { emotes, ok } = combine(results)
    if (!ok && globalEmotes === pending) globalEmotes = null
    return emotes
  })
  globalEmotes = pending
  return pending
}

export function loadRoomEmotes(roomId: string, channelLogin: string): Promise<ProviderEmotes> {
  const cached = roomEmotes.get(roomId)
  if (cached) return cached
  const pending: Promise<ProviderEmotes> = Promise.all([
    settle(() => fetchSevenTvRoom(roomId)),
    settle(() => fetchBttvRoom(roomId, channelLogin)),
    settle(() => fetchFfzRoom(roomId)),
  ]).then((results) => {
    const { emotes, ok } = combine(results)
    if (!ok && roomEmotes.get(roomId) === pending) roomEmotes.delete(roomId)
    return emotes
  })
  roomEmotes.set(roomId, pending)
  return pending
}

/** Replace a channel's cached emotes after a live change, so later loads see it. */
export function setCachedRoomEmotes(roomId: string, emotes: ProviderEmotes) {
  roomEmotes.set(roomId, Promise.resolve(emotes))
}

export type EmoteReloadResult = {
  emotes: ProviderEmotes
  /** Providers that could not be reached; their previous emotes are kept. */
  failed: Exclude<EmoteProvider, 'twitch'>[]
}

/** Fetch a channel's emotes again, bypassing the cache. */
export async function reloadRoomEmotes(
  roomId: string,
  channelLogin: string,
  previous: ProviderEmotes | null
): Promise<EmoteReloadResult> {
  const pending = Promise.all([
    attempt(() => fetchSevenTvRoom(roomId), previous?.['7tv']),
    attempt(() => fetchBttvRoom(roomId, channelLogin), previous?.bttv),
    attempt(() => fetchFfzRoom(roomId), previous?.ffz),
  ])
  const emotesPromise = pending.then(([seventv, bttv, ffz]) => ({
    '7tv': seventv.entries,
    bttv: bttv.entries,
    ffz: ffz.entries,
  }))
  roomEmotes.set(roomId, emotesPromise)

  const [seventv, bttv, ffz] = await pending
  const failed: EmoteReloadResult['failed'] = []
  if (!seventv.ok) failed.push('7tv')
  if (!bttv.ok) failed.push('bttv')
  if (!ffz.ok) failed.push('ffz')
  // Nothing to fall back on: don't cache a partial result forever.
  if (failed.length > 0 && !previous && roomEmotes.get(roomId) === emotesPromise) roomEmotes.delete(roomId)
  return { emotes: await emotesPromise, failed }
}

export function buildEmoteCatalog(
  room: ProviderEmotes | null,
  global: ProviderEmotes | null
): EmoteCatalog {
  const catalog: EmoteCatalog = new Map()
  for (const provider of PROVIDER_PRIORITY) {
    for (const entry of [...(room?.[provider] ?? []), ...(global?.[provider] ?? [])]) {
      if (!catalog.has(entry.code)) {
        catalog.set(entry.code, entry)
      }
    }
  }
  return catalog
}

// ---------- measured aspect ratios ----------

const measuredAspect = new Map<string, number>()

export function getEmoteAspect(url: string, fallback?: number) {
  return measuredAspect.get(url) ?? fallback ?? 1
}

export function rememberEmoteAspect(url: string, aspect: number) {
  if (Number.isFinite(aspect) && aspect > 0) {
    measuredAspect.set(url, aspect)
  }
}
