export type EmoteProvider = 'twitch' | 'bttv' | 'ffz' | '7tv'

export type EmoteEntry = {
  id: string
  code: string
  provider: EmoteProvider
  url: string
  /** width / height when the provider tells us; otherwise measured on load. */
  aspect?: number
  zeroWidth?: boolean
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

export async function fetchJson<T>(
  url: string,
  init?: RequestInit,
  timeoutMs = FETCH_TIMEOUT_MS
): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, { ...init, signal: controller.signal })
    if (!response.ok) {
      throw new Error(`Request failed (${response.status}): ${url}`)
    }
    return (await response.json()) as T
  } finally {
    clearTimeout(timer)
  }
}

// ---------- BTTV ----------

type BttvEmote = { id: string; code: string; imageType?: string }

function mapBttv(emote: BttvEmote): EmoteEntry {
  return {
    id: emote.id,
    code: emote.code,
    provider: 'bttv',
    url: `https://cdn.betterttv.net/emote/${encodeURIComponent(emote.id)}/2x.${emote.imageType ?? 'webp'}`,
    zeroWidth: BTTV_ZERO_WIDTH.has(emote.code),
  }
}

async function fetchBttvGlobal() {
  const emotes = await fetchJson<BttvEmote[]>(
    'https://api.betterttv.net/3/cached/emotes/global'
  )
  return emotes.map(mapBttv)
}

async function fetchBttvRoom(roomId: string) {
  const payload = await fetchJson<{
    channelEmotes?: BttvEmote[]
    sharedEmotes?: BttvEmote[]
  }>(`https://api.betterttv.net/3/cached/users/twitch/${encodeURIComponent(roomId)}`)
  return [...(payload.channelEmotes ?? []), ...(payload.sharedEmotes ?? [])].map(
    mapBttv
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

type SevenTvEmote = {
  id: string
  name: string
  data?: {
    flags?: number
    host?: {
      url?: string
      files?: { name: string; width?: number; height?: number; format?: string }[]
    }
  }
}

function mapSevenTv(emote: SevenTvEmote): EmoteEntry | null {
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
  }
}

async function fetchSevenTvGlobal() {
  const payload = await fetchJson<{ emotes?: SevenTvEmote[] }>(
    'https://7tv.io/v3/emote-sets/global'
  )
  return compact((payload.emotes ?? []).map(mapSevenTv))
}

async function fetchSevenTvRoom(roomId: string) {
  const payload = await fetchJson<{ emote_set?: { emotes?: SevenTvEmote[] } }>(
    `https://7tv.io/v3/users/twitch/${encodeURIComponent(roomId)}`
  )
  return compact((payload.emote_set?.emotes ?? []).map(mapSevenTv))
}

// ---------- loading + caching ----------

async function settle(task: () => Promise<EmoteEntry[]>) {
  try {
    return await task()
  } catch {
    return []
  }
}

type ProviderResult = { entries: EmoteEntry[]; ok: boolean }

async function attempt(task: () => Promise<EmoteEntry[]>, fallback: EmoteEntry[] = []): Promise<ProviderResult> {
  try {
    return { entries: await task(), ok: true }
  } catch {
    return { entries: fallback, ok: false }
  }
}

let globalEmotes: Promise<ProviderEmotes> | null = null
const roomEmotes = new Map<string, Promise<ProviderEmotes>>()

export function loadGlobalEmotes(): Promise<ProviderEmotes> {
  globalEmotes ??= Promise.all([
    settle(fetchSevenTvGlobal),
    settle(fetchBttvGlobal),
    settle(fetchFfzGlobal),
  ]).then(([seventv, bttv, ffz]) => ({ '7tv': seventv, bttv, ffz }))
  return globalEmotes
}

export function loadRoomEmotes(roomId: string): Promise<ProviderEmotes> {
  let pending = roomEmotes.get(roomId)
  if (!pending) {
    pending = Promise.all([
      settle(() => fetchSevenTvRoom(roomId)),
      settle(() => fetchBttvRoom(roomId)),
      settle(() => fetchFfzRoom(roomId)),
    ]).then(([seventv, bttv, ffz]) => ({ '7tv': seventv, bttv, ffz }))
    roomEmotes.set(roomId, pending)
  }
  return pending
}

export type EmoteReloadResult = {
  emotes: ProviderEmotes
  /** Providers that could not be reached; their previous emotes are kept. */
  failed: Exclude<EmoteProvider, 'twitch'>[]
}

/** Fetch a channel's emotes again, bypassing the cache. */
export async function reloadRoomEmotes(
  roomId: string,
  previous: ProviderEmotes | null
): Promise<EmoteReloadResult> {
  const pending = Promise.all([
    attempt(() => fetchSevenTvRoom(roomId), previous?.['7tv']),
    attempt(() => fetchBttvRoom(roomId), previous?.bttv),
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
