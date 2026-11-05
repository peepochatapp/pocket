import { lowerEmoteCode } from '@/lib/chat/completion'
import {
  getEmoteAspect,
  type EmoteEntry,
  type EmoteProvider,
  type ProviderEmotes,
} from '@/lib/emotes/emotes'

export const MENU_PROVIDERS = [
  'twitch',
  '7tv',
  'bttv',
  'ffz',
] as const satisfies readonly EmoteProvider[]

export const PROVIDER_LABELS: Record<EmoteProvider, string> = {
  twitch: 'Twitch',
  '7tv': '7TV',
  bttv: 'BTTV',
  ffz: 'FFZ',
}

export type MenuSectionIcon =
  | { kind: 'channel'; ownerId: string | null }
  | { kind: 'provider'; provider: EmoteProvider }
  | { kind: 'emote' }

export type MenuSection = {
  id: string
  label: string
  icon: MenuSectionIcon
  emotes: EmoteEntry[]
}

export type MenuPage = {
  provider: EmoteProvider
  sections: MenuSection[]
  count: number
}

export type RatioBucket = 1 | 2 | 3 | 4

export function ratioBucket(emote: EmoteEntry): RatioBucket {
  const ratio = getEmoteAspect(emote.url, emote.aspect)
  if (ratio <= 1) return 1
  if (ratio <= 1.5625) return 2
  if (ratio <= 2.125) return 3
  return 4
}

function compareCodes(left: EmoteEntry, right: EmoteEntry) {
  const a = lowerEmoteCode(left)
  const b = lowerEmoteCode(right)
  if (a !== b) return a < b ? -1 : 1
  return left.code < right.code ? -1 : left.code > right.code ? 1 : 0
}

function sortEmotes(emotes: EmoteEntry[]) {
  const buckets = new Map<EmoteEntry, RatioBucket>()
  for (const emote of emotes) buckets.set(emote, ratioBucket(emote))
  return emotes.sort(
    (left, right) => buckets.get(left)! - buckets.get(right)! || compareCodes(left, right),
  )
}

function sectionBuilder() {
  const claimed = new Set<string>()
  const sections: MenuSection[] = []
  return {
    sections,
    add(section: Omit<MenuSection, 'emotes'>, emotes: readonly EmoteEntry[] | undefined) {
      if (!emotes) return
      const kept: EmoteEntry[] = []
      for (const emote of emotes) {
        const key = lowerEmoteCode(emote)
        if (claimed.has(key)) continue
        claimed.add(key)
        kept.push(emote)
      }
      if (kept.length > 0) sections.push({ ...section, emotes: sortEmotes(kept) })
    },
  }
}

const ENTITLEMENTS: { type: string; label: string }[] = [
  { type: 'bitstier', label: 'Bits' },
  { type: 'hypetrain', label: 'Hype Train' },
  { type: 'limitedtime', label: 'Limited time' },
  { type: 'rewards', label: 'Rewards' },
  { type: 'prime', label: 'Prime Gaming' },
  { type: 'turbo', label: 'Turbo' },
  { type: 'twofactor', label: 'Two-factor auth' },
  { type: 'channelpoints', label: 'Channel points' },
]
const ENTITLEMENT_TYPES = new Set(ENTITLEMENTS.map((entry) => entry.type))
const SKIPPED_TYPES = new Set(['smilies'])

function formatEmoteType(type: string) {
  if (type === 'owl2019') return 'Overwatch League 2019'
  return type
    .replace(/([a-z])([0-9])/gi, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase())
}

function isTwitchGlobalOwner(ownerId: string | undefined) {
  return !ownerId || !/^[1-9]\d*$/.test(ownerId)
}

function push<K>(map: Map<K, EmoteEntry[]>, key: K, emote: EmoteEntry) {
  const list = map.get(key)
  if (list) list.push(emote)
  else map.set(key, [emote])
}

type Names = {
  channelName: string
  ownerName: (ownerId: string) => string | undefined
}

function twitchSections(
  emotes: readonly EmoteEntry[],
  followerEmotes: readonly EmoteEntry[],
  roomId: string | null,
  { channelName, ownerName }: Names,
) {
  const channel = new Map<'sub' | 'follower' | 'unlocks', EmoteEntry[]>()
  const subsByOwner = new Map<string, EmoteEntry[]>()
  const pointsByOwner = new Map<string, EmoteEntry[]>()
  const byType = new Map<string, EmoteEntry[]>()
  const globals: EmoteEntry[] = []
  const followersByOwner = new Map<string, EmoteEntry[]>()

  for (const emote of [...emotes, ...followerEmotes]) {
    const type = emote.emoteType?.trim().toLowerCase() ?? ''
    if (SKIPPED_TYPES.has(type)) continue
    const owner = emote.ownerId
    if (roomId && owner === roomId) {
      push(
        channel,
        type === 'subscriptions' ? 'sub' : type === 'follower' ? 'follower' : 'unlocks',
        emote,
      )
    } else if (type === 'subscriptions' && !isTwitchGlobalOwner(owner)) {
      push(subsByOwner, owner!, emote)
    } else if (type === 'follower' && !isTwitchGlobalOwner(owner)) {
      push(followersByOwner, owner!, emote)
    } else if (type === 'channelpoints' && !isTwitchGlobalOwner(owner)) {
      push(pointsByOwner, owner!, emote)
    } else if (type === 'globals' || !type) {
      globals.push(emote)
    } else {
      push(byType, type, emote)
    }
  }

  for (const [ownerId, followers] of followersByOwner) {
    subsByOwner.get(ownerId)?.push(...followers)
  }

  const ownerLabel = (ownerId: string) => ownerName(ownerId) ?? 'Channel'
  const byOwnerName = (left: string, right: string) => {
    const a = ownerName(left)?.toLowerCase()
    const b = ownerName(right)?.toLowerCase()
    if (a && b) return a < b ? -1 : a > b ? 1 : 0
    if (a || b) return a ? -1 : 1
    return left < right ? -1 : 1
  }

  const { sections, add } = sectionBuilder()
  const here = { kind: 'channel', ownerId: roomId } as const
  add({ id: 'channel-sub', label: `${channelName} subscriber`, icon: here }, channel.get('sub'))
  add(
    { id: 'channel-follower', label: `${channelName} follower`, icon: here },
    channel.get('follower'),
  )
  add(
    { id: 'channel-unlocks', label: `${channelName} unlocks`, icon: here },
    channel.get('unlocks'),
  )

  for (const ownerId of [...subsByOwner.keys()].sort(byOwnerName)) {
    add(
      {
        id: `sub-${ownerId}`,
        label: `${ownerLabel(ownerId)}'s emotes`,
        icon: { kind: 'channel', ownerId },
      },
      subsByOwner.get(ownerId),
    )
  }
  for (const { type, label } of ENTITLEMENTS) {
    add({ id: `type-${type}`, label, icon: { kind: 'emote' } }, byType.get(type))
  }
  for (const type of [...byType.keys()].filter((key) => !ENTITLEMENT_TYPES.has(key)).sort()) {
    add(
      { id: `type-${type}`, label: formatEmoteType(type), icon: { kind: 'emote' } },
      byType.get(type),
    )
  }
  for (const ownerId of [...pointsByOwner.keys()].sort(byOwnerName)) {
    add(
      {
        id: `points-${ownerId}`,
        label: `${ownerLabel(ownerId)} channel points`,
        icon: { kind: 'channel', ownerId },
      },
      pointsByOwner.get(ownerId),
    )
  }
  add(
    { id: 'global', label: 'Twitch global', icon: { kind: 'provider', provider: 'twitch' } },
    globals,
  )
  return sections
}

function providerSections(
  provider: Exclude<EmoteProvider, 'twitch'>,
  channel: ProviderEmotes | null,
  global: ProviderEmotes | null,
  roomId: string | null,
  { channelName }: Names,
) {
  const { sections, add } = sectionBuilder()
  add(
    { id: 'channel', label: channelName, icon: { kind: 'channel', ownerId: roomId } },
    channel?.[provider],
  )
  add(
    {
      id: 'global',
      label: `${PROVIDER_LABELS[provider]} global`,
      icon: { kind: 'provider', provider },
    },
    global?.[provider],
  )
  return sections
}

export type MenuSource = {
  userEmotes: readonly EmoteEntry[] | null
  followerEmotes: readonly EmoteEntry[]
  channel: ProviderEmotes | null
  global: ProviderEmotes | null
  roomId: string | null
  channelName: string
  ownerName: (ownerId: string) => string | undefined
}

export function buildMenuPages({
  userEmotes,
  followerEmotes,
  channel,
  global,
  roomId,
  channelName,
  ownerName,
}: MenuSource): MenuPage[] {
  const names = { channelName, ownerName }
  return MENU_PROVIDERS.map((provider) => {
    const sections =
      provider === 'twitch'
        ? twitchSections(userEmotes ?? [], followerEmotes, roomId, names)
        : providerSections(provider, channel, global, roomId, names)
    return { provider, sections, count: countEmotes(sections) }
  })
}

function countEmotes(sections: readonly MenuSection[]) {
  let count = 0
  for (const section of sections) count += section.emotes.length
  return count
}

function matchRank(entry: EmoteEntry, needle: string) {
  const lower = lowerEmoteCode(entry)
  const at = lower.indexOf(needle)
  if (at === -1) return -1
  if (at === 0) return lower.length === needle.length ? 0 : 1
  const code = entry.code
  const startsWord = code[at] !== code[at]!.toLowerCase() || !/[a-z0-9]/i.test(code[at - 1]!)
  return startsWord ? 2 : 3
}

export function searchMenuPages(pages: readonly MenuPage[], needle: string): EmoteEntry[] {
  if (!needle) return []
  const seen = new Set<string>()
  const ranked: { entry: EmoteEntry; rank: number; order: number }[] = []
  for (const page of pages) {
    for (const section of page.sections) {
      for (const entry of section.emotes) {
        if (seen.has(entry.code)) continue
        const rank = matchRank(entry, needle)
        if (rank < 0) continue
        seen.add(entry.code)
        ranked.push({ entry, rank, order: ranked.length })
      }
    }
  }
  ranked.sort(
    (a, b) =>
      a.rank - b.rank ||
      a.entry.code.length - b.entry.code.length ||
      compareCodes(a.entry, b.entry) ||
      a.order - b.order,
  )
  return ranked.map((item) => item.entry)
}
