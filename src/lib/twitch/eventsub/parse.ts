import { buildTwitchEmoteCdnUrl } from '@/lib/twitch/twitch-api'
import type { TwitchBadge, TwitchEmote } from '@/lib/twitch/twitch-chat'

export function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

export type EventSubMessageBody = {
  text: string
  emotes: TwitchEmote[]
  bits: number | null
}

function cheermoteBits(cheermote: unknown): number {
  const raw = asRecord(cheermote)?.bits
  const bits = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number.parseInt(raw, 10) : 0
  return Number.isFinite(bits) && bits > 0 ? bits : 0
}

/** Text, Twitch emotes and bits from a v2 `fragments` array. */
export function bodyFromFragments(fragments: unknown): EventSubMessageBody {
  if (!Array.isArray(fragments)) return { text: '', emotes: [], bits: null }

  let text = ''
  const emotes: TwitchEmote[] = []
  let bits = 0
  for (const fragment of fragments) {
    const record = asRecord(fragment)
    const fragmentText = asString(record?.text)
    if (!record || !fragmentText) continue

    const type = asString(record.type)
    if (type === 'cheermote') bits += cheermoteBits(record.cheermote)
    const start = text.length
    text += fragmentText
    if (type !== 'emote') continue

    const emoteId = asString(asRecord(record.emote)?.id).trim()
    if (!emoteId) continue
    emotes.push({
      id: emoteId,
      code: fragmentText,
      provider: 'twitch',
      imageUrl: buildTwitchEmoteCdnUrl(emoteId),
      start,
      end: text.length - 1,
    })
  }
  return { text, emotes, bits: bits > 0 ? bits : null }
}

/** v1 events put the text in `message` and emotes (without positions) in `fragments.emotes`. */
function emotesFromV1Fragments(text: string, fragments: unknown): TwitchEmote[] {
  const list = asRecord(fragments)?.emotes
  if (!Array.isArray(list) || !text) return []
  const emotes: TwitchEmote[] = []
  let searchFrom = 0
  for (const entry of list) {
    const emote = asRecord(entry)
    const code = asString(emote?.text)
    const emoteId = asString(emote?.id).trim()
    if (!code || !emoteId) continue
    const start = text.indexOf(code, searchFrom)
    if (start < 0) continue
    const end = start + code.length - 1
    searchFrom = end + 1
    emotes.push({ id: emoteId, code, provider: 'twitch', imageUrl: buildTwitchEmoteCdnUrl(emoteId), start, end })
  }
  return emotes
}

/** Message text and emotes from an event, whichever version it is. */
export function parseEventSubMessageBody(event: Record<string, unknown>): EventSubMessageBody {
  const message = event.message
  if (typeof message === 'string') {
    return { text: message, emotes: emotesFromV1Fragments(message, event.fragments), bits: null }
  }
  const record = asRecord(message)
  if (!record) return { text: '', emotes: [], bits: null }

  const fromFragments = bodyFromFragments(record.fragments)
  const text = asString(record.text) || fromFragments.text
  if (fromFragments.emotes.length > 0) return { ...fromFragments, text }
  return { text, emotes: emotesFromV1Fragments(text, event.fragments), bits: fromFragments.bits }
}

export function badgesFromEventSub(value: unknown): TwitchBadge[] {
  if (!Array.isArray(value)) return []
  const badges: TwitchBadge[] = []
  for (const entry of value) {
    const record = asRecord(entry)
    const set = asString(record?.set_id).trim()
    if (!set) continue
    badges.push({ set, version: asString(record?.id).trim() || '1' })
  }
  return badges
}

/** The logins a channel.moderate event acts on, to replace IRC's anonymous notices. */
export function extractModerateTargetNames(event: Record<string, unknown>): string[] {
  const action = asString(event.action).trim()
  const target = action ? asRecord(event[action]) : null
  if (!target) return []
  const names = [target.user_login, target.user_name]
    .map((value) => asString(value).trim())
    .filter(Boolean)
  return [...new Set(names)]
}

/** The user an event is about, from its user_id / user_login / user_name fields. */
export function eventUser(
  event: Record<string, unknown>,
  prefix = 'user'
): { userId: string | null; userName: string; displayName: string } | null {
  const userId = asString(event[`${prefix}_id`]).trim() || null
  const login = asString(event[`${prefix}_login`]).trim().toLowerCase()
  const displayName = asString(event[`${prefix}_name`]).trim() || login
  if (!login && !displayName) return null
  return { userId, userName: login || displayName.toLowerCase(), displayName }
}
