import { fetchJson, type EmoteEntry, type EmoteProvider } from '@/lib/emotes/emotes'
import { fetchIvrEmote } from '@/lib/twitch/ivr'

export const EMOTE_PROVIDERS: Record<EmoteProvider, { label: string; icon: number }> = {
  twitch: { label: 'Twitch', icon: require('@/../assets/images/providers/twitch.svg') },
  '7tv': { label: '7TV', icon: require('@/../assets/images/providers/7tv.svg') },
  bttv: { label: 'BTTV', icon: require('@/../assets/images/providers/bttv.svg') },
  ffz: { label: 'FFZ', icon: require('@/../assets/images/providers/ffz.svg') },
}

export type EmotePerson = {
  name: string
  /** Twitch login, when we can link to their channel. */
  login: string | null
}

export type EmoteDetails = {
  /** The emote's real name; differs from the code when the channel aliased it. */
  name: string
  uploader: EmotePerson | null
  artist: EmotePerson | null
  /** Twitch emotes only: the channel the emote belongs to. */
  owner: EmotePerson | null
  /** Twitch emotes only, e.g. "Tier 1 sub" or "Follower". */
  kind: string | null
}

/** Where "View emote on …" goes. Twitch has no public emote pages. */
export function emotePageUrl(emote: EmoteEntry): string | null {
  const id = encodeURIComponent(emote.id)
  switch (emote.provider) {
    case '7tv':
      return `https://7tv.app/emotes/${id}`
    case 'bttv':
      return `https://betterttv.com/emotes/${id}`
    case 'ffz':
      return `https://www.frankerfacez.com/emoticon/${id}`
    case 'twitch':
      return null
  }
}

/** The largest image each CDN offers; chat uses the 2x size. */
export function largeEmoteUrl(emote: EmoteEntry): string {
  switch (emote.provider) {
    case 'twitch':
      return emote.url.replace(/\/2\.0$/, '/3.0')
    case '7tv':
      return emote.url.replace(/\/2x\.(\w+)$/, '/4x.$1')
    case 'bttv':
      return emote.url.replace(/\/2x\.(\w+)$/, '/3x.$1')
    case 'ffz':
      return emote.url.replace(/\/2(\.\w+)?$/, '/4$1')
  }
}

function person(name: string | undefined | null, login: string | undefined | null): EmotePerson | null {
  const display = name?.trim() || login?.trim()
  if (!display) return null
  return { name: display, login: login?.trim().toLowerCase() || null }
}

function twitchKind(type: string | null, tier: string | null): string | null {
  switch (type?.toUpperCase()) {
    case 'SUBSCRIPTIONS': {
      const level = tier ? Number.parseInt(tier, 10) / 1000 : NaN
      return Number.isFinite(level) && level >= 1 ? `Tier ${level} sub` : 'Subscriber'
    }
    case 'FOLLOWER':
      return 'Follower'
    case 'GLOBALS':
      return 'Global'
    case 'BITS_BADGE_TIERS':
      return 'Bits reward'
    case 'CHANNEL_POINTS':
      return 'Channel points'
    default:
      return null
  }
}

async function loadTwitch(emote: EmoteEntry): Promise<EmoteDetails> {
  const ivr = await fetchIvrEmote(emote.id)
  return {
    name: ivr?.emoteCode?.trim() || emote.code,
    uploader: null,
    artist: person(ivr?.artist?.displayName, ivr?.artist?.login),
    owner: person(ivr?.channelName, ivr?.channelLogin),
    kind: twitchKind(ivr?.emoteType ?? null, ivr?.emoteTier ?? null),
  }
}

async function loadSevenTv(emote: EmoteEntry): Promise<EmoteDetails> {
  const payload = await fetchJson<{
    name?: string
    owner?: { username?: string; display_name?: string }
  }>(`https://7tv.io/v3/emotes/${encodeURIComponent(emote.id)}`)
  return {
    name: payload.name?.trim() || emote.code,
    uploader: person(payload.owner?.display_name, payload.owner?.username),
    artist: null,
    owner: null,
    kind: null,
  }
}

async function loadBttv(emote: EmoteEntry): Promise<EmoteDetails> {
  const payload = await fetchJson<{
    code?: string
    user?: { name?: string; displayName?: string }
  }>(`https://api.betterttv.net/3/emotes/${encodeURIComponent(emote.id)}`)
  return {
    name: payload.code?.trim() || emote.code,
    uploader: person(payload.user?.displayName, payload.user?.name),
    artist: null,
    owner: null,
    kind: null,
  }
}

async function loadFfz(emote: EmoteEntry): Promise<EmoteDetails> {
  const payload = await fetchJson<{
    emote?: { name?: string; owner?: { name?: string; display_name?: string } }
  }>(`https://api.frankerfacez.com/v1/emote/${encodeURIComponent(emote.id)}`)
  return {
    name: payload.emote?.name?.trim() || emote.code,
    uploader: person(payload.emote?.owner?.display_name, payload.emote?.owner?.name),
    artist: null,
    owner: null,
    kind: null,
  }
}

const cache = new Map<string, Promise<EmoteDetails>>()

/** Uploader, artist and alias info for the emote card. Cached per emote. */
export function loadEmoteDetails(emote: EmoteEntry): Promise<EmoteDetails> {
  const key = `${emote.provider}:${emote.id}`
  let pending = cache.get(key)
  if (!pending) {
    const loader =
      emote.provider === 'twitch'
        ? loadTwitch
        : emote.provider === '7tv'
          ? loadSevenTv
          : emote.provider === 'bttv'
            ? loadBttv
            : loadFfz
    pending = loader(emote)
    // Let a failed lookup be retried next time the card opens.
    pending.catch(() => cache.delete(key))
    cache.set(key, pending)
  }
  return pending
}
