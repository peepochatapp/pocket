import { getJson } from '@/lib/net/http'

/**
 * Cheermotes ("Cheer100", "Kappa500"...) from Helix, ported from Peepochat.
 * A word in a message with bits is a cheer when it's a known prefix followed
 * by an amount; the amount picks the tier, which sets the image and color.
 */

export type CheermoteTier = {
  minBits: number
  id: string
  color: string
  url: string
}

export type CheermoteSet = {
  prefix: string
  /** Highest tier first. */
  tiers: CheermoteTier[]
}

export type CheermoteMatch = {
  prefix: string
  amount: number
  color: string
  url: string
}

/** Longest prefix first, so "CheerWhal" wins over "Cheer". */
export type CheermoteCatalog = CheermoteSet[]

type HelixImages = Record<string, string> | undefined

type HelixCheermote = {
  prefix: string
  tiers: {
    min_bits: number
    id: string
    color: string
    images?: { dark?: { animated?: HelixImages; static?: HelixImages } }
  }[]
}

const AMOUNT_PATTERN = /^[1-9][0-9]*$/

function pickImage(images: HelixImages) {
  if (!images) return ''
  // 2x reads crisply at Pocket's emote size; fall back to whatever exists.
  return images['2'] ?? images['1.5'] ?? images['1'] ?? Object.values(images)[0] ?? ''
}

function buildCatalog(data: HelixCheermote[]): CheermoteCatalog {
  const sets: CheermoteCatalog = []
  for (const entry of data) {
    const prefix = entry.prefix?.trim()
    if (!prefix) continue
    const tiers = (entry.tiers ?? [])
      .flatMap((tier): CheermoteTier[] => {
        const dark = tier.images?.dark
        const url = pickImage(dark?.animated) || pickImage(dark?.static)
        return url ? [{ minBits: tier.min_bits, id: tier.id, color: tier.color, url }] : []
      })
      .sort((a, b) => b.minBits - a.minBits)
    if (tiers.length > 0) sets.push({ prefix, tiers })
  }
  return sets.sort((a, b) => b.prefix.length - a.prefix.length)
}

const CDN = 'https://d3aqoihi2n8ty8.cloudfront.net/actions/cheer/dark/animated'

/** The plain "Cheer" set, used until Helix answers or when signed out. */
export const DEFAULT_CHEERMOTES: CheermoteCatalog = [
  {
    prefix: 'Cheer',
    tiers: [
      [100000, '#f43021'],
      [10000, '#f43021'],
      [5000, '#2ecc71'],
      [1000, '#0099fe'],
      [500, '#1db2a5'],
      [100, '#9c3ee8'],
      [1, '#979797'],
    ].map(([minBits, color]) => ({
      minBits: minBits as number,
      id: String(minBits),
      color: color as string,
      url: `${CDN}/${minBits}/2.gif`,
    })),
  },
]

export function matchCheermote(catalog: CheermoteCatalog, word: string): CheermoteMatch | null {
  for (const set of catalog) {
    const length = set.prefix.length
    if (word.length <= length) continue
    if (word.slice(0, length).toLowerCase() !== set.prefix.toLowerCase()) continue
    const amountText = word.slice(length)
    if (!AMOUNT_PATTERN.test(amountText)) continue
    const amount = Number(amountText)
    const tier = set.tiers.find((candidate) => amount >= candidate.minBits) ?? set.tiers[set.tiers.length - 1]
    if (!tier) continue
    return { prefix: set.prefix, amount, color: tier.color, url: tier.url }
  }
  return null
}

const cache = new Map<string, Promise<CheermoteCatalog>>()

/** Global cheermotes plus the channel's own. Cached per channel for the session. */
export function fetchCheermotes(
  broadcasterId: string,
  accessToken: string,
  clientId: string
): Promise<CheermoteCatalog> {
  let pending = cache.get(broadcasterId)
  if (!pending) {
    pending = getJson<{ data?: HelixCheermote[] }>(
      `https://api.twitch.tv/helix/bits/cheermotes?broadcaster_id=${encodeURIComponent(broadcasterId)}`,
      { Authorization: `Bearer ${accessToken}`, 'Client-Id': clientId }
    )
      .then((payload) => {
        const catalog = buildCatalog(payload.data ?? [])
        return catalog.length > 0 ? catalog : DEFAULT_CHEERMOTES
      })
      .catch((error: unknown) => {
        cache.delete(broadcasterId)
        throw error
      })
    cache.set(broadcasterId, pending)
  }
  return pending
}
