import { fetchJson } from '@/lib/emotes/emotes'

/**
 * api.ivr.fi fills in what Helix won't give a regular viewer: profile
 * banners, sub age and a channel's mods/VIPs. No auth needed.
 */
const IVR_URL = 'https://api.ivr.fi/v2/twitch'

function clean(login: string) {
  return login.trim().replace(/^[#@]/, '').toLowerCase()
}

/** Resolves to null on 404, which IVR uses for "nothing to report". */
async function ivrGet<T>(path: string): Promise<T | null> {
  try {
    return await fetchJson<T>(`${IVR_URL}/${path}`)
  } catch (error) {
    if (error instanceof Error && error.message.includes('(404)')) return null
    throw error
  }
}

export type IvrSubage = {
  statusHidden: boolean
  cumulative: { months: number } | null
  streak: { months: number } | null
  /** Present while the sub is active. */
  meta: { type: string; tier: string } | null
}

export function fetchIvrSubage(userLogin: string, channelLogin: string) {
  return ivrGet<IvrSubage>(
    `subage/${encodeURIComponent(clean(userLogin))}/${encodeURIComponent(clean(channelLogin))}`
  )
}

export type IvrUser = {
  id: string
  login: string
  banner: string | null
  banned: boolean
}

export async function fetchIvrUser(login: string): Promise<IvrUser | null> {
  const payload = await ivrGet<IvrUser[]>(`user?login=${encodeURIComponent(clean(login))}`)
  return payload?.[0] ?? null
}

export type IvrModVip = {
  mods: { id: string; login: string }[]
  vips: { id: string; login: string }[]
}

const MODVIP_TTL_MS = 60_000
const modVipCache = new Map<string, { at: number; request: Promise<IvrModVip> }>()

/** A channel's mods and VIPs, cached for a minute since cards open often. */
export function fetchIvrModVip(channelLogin: string, fresh = false): Promise<IvrModVip> {
  const channel = clean(channelLogin)
  const cached = modVipCache.get(channel)
  if (cached && !fresh && Date.now() - cached.at < MODVIP_TTL_MS) return cached.request

  const request = ivrGet<IvrModVip>(`modvip/${encodeURIComponent(channel)}`).then(
    (payload) => ({ mods: payload?.mods ?? [], vips: payload?.vips ?? [] })
  )
  request.catch(() => {
    if (modVipCache.get(channel)?.request === request) modVipCache.delete(channel)
  })
  modVipCache.set(channel, { at: Date.now(), request })
  return request
}

export type IvrEmote = {
  channelName: string | null
  channelLogin: string | null
  artist: { displayName: string; login: string } | null
  emoteCode: string
  emoteType: string | null
  emoteTier: string | null
}

export function fetchIvrEmote(emoteId: string) {
  return ivrGet<IvrEmote>(`emotes/${encodeURIComponent(emoteId)}?id=true`)
}
