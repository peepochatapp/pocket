import { getJson } from '@/lib/net/http'
import { getJsonItem, setJsonItem } from '@/lib/peepochat/storage'

/**
 * OwO+ badges: shown next to Patreon members' names, from the same
 * api.rcw.lol endpoints and with the same cache lifetimes as Peepochat.
 */

export type MemberBadge = {
  title: string
  url: string
}

type BadgeDefinition = { id: number; name: string; description: string; image: string }
type MemberAssignment = { userId: string; badge: string | null }
type Cached<T> = { cachedAt: number; data: T }

const BASE_URL = 'https://api.rcw.lol/members'
const DEFINITIONS_KEY = 'peepochat_pocket.rcw.member-badges'
const ASSIGNMENTS_KEY = 'peepochat_pocket.rcw.member-list'
const DEFINITIONS_TTL_MS = 24 * 60 * 60 * 1000
const ASSIGNMENTS_TTL_MS = 15 * 60 * 1000

async function cachedFetch<T>(key: string, url: string, ttlMs: number): Promise<T> {
  const cached = await getJsonItem<Cached<T>>(key)
  if (cached && Date.now() - cached.cachedAt < ttlMs) return cached.data
  try {
    const data = await getJson<T>(url)
    void setJsonItem(key, { cachedAt: Date.now(), data } satisfies Cached<T>).catch(() => {})
    return data
  } catch (error) {
    // Offline: an expired list beats no badges.
    if (cached) return cached.data
    throw error
  }
}

/** Twitch user id to that member's badge. */
export async function loadMemberBadges(): Promise<Map<string, MemberBadge>> {
  const [definitions, assignments] = await Promise.all([
    cachedFetch<BadgeDefinition[]>(DEFINITIONS_KEY, `${BASE_URL}/badges`, DEFINITIONS_TTL_MS),
    cachedFetch<MemberAssignment[]>(ASSIGNMENTS_KEY, `${BASE_URL}/list`, ASSIGNMENTS_TTL_MS),
  ])
  const byId = new Map<number, MemberBadge>()
  for (const definition of definitions) {
    if (definition.image) byId.set(definition.id, { title: definition.name, url: definition.image })
  }
  const index = new Map<string, MemberBadge>()
  for (const assignment of assignments) {
    if (assignment.badge == null) continue
    const badge = byId.get(Number.parseInt(assignment.badge, 10))
    if (badge) index.set(assignment.userId, badge)
  }
  return index
}

/** How often to refresh the member list while Pocket runs. */
export const MEMBER_BADGES_REFRESH_MS = ASSIGNMENTS_TTL_MS
