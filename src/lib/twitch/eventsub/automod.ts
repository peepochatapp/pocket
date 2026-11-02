import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'
import {
  EMPTY_SYSTEM_MESSAGE_META,
  type TwitchBadge,
  type TwitchEmote,
  type TwitchNoticeActor,
  type TwitchSystemMessage,
} from '@/lib/twitch/twitch-chat'

import { asRecord, asString, badgesFromEventSub, eventUser, parseEventSubMessageBody } from './parse'

export type AutomodHeldStatus = 'pending' | 'approved' | 'denied' | 'expired'

/** Why AutoMod held a message. */
export type AutomodHoldReason =
  | { kind: 'automod'; category: string; level: number | null; flagged: string[] }
  | { kind: 'blocked_term'; flagged: string[] }

/** A chat message AutoMod is holding for moderators to approve or deny. */
export type AutomodHeldMessage = {
  /** Timeline id; unique per channel. */
  id: string
  /** Twitch's id, used to approve or deny. */
  messageId: string
  channel: string
  roomId: string | null
  userId: string
  userName: string
  displayName: string
  text: string
  emotes: TwitchEmote[]
  badges: TwitchBadge[]
  receivedAt: string
  reason: AutomodHoldReason | null
  status: AutomodHeldStatus
  /** Who approved or denied it, once someone has. */
  resolvedBy: TwitchNoticeActor | null
}

function parseStatus(value: unknown): AutomodHeldStatus | null {
  const status = asString(value).trim().toLowerCase()
  return status === 'pending' || status === 'approved' || status === 'denied' || status === 'expired'
    ? status
    : null
}

export function automodHeldId(channelLogin: string, messageId: string) {
  return `${normalizeChannelLogin(channelLogin)}:automod:${messageId.trim()}`
}

/** The text inside each boundary, so the sheet can show what was flagged. */
function flaggedText(text: string, boundaries: unknown[]): string[] {
  const chars = Array.from(text)
  const found: string[] = []
  for (const entry of boundaries) {
    const boundary = asRecord(entry)
    const start = Number(boundary?.start_pos)
    const end = Number(boundary?.end_pos)
    if (!Number.isInteger(start) || !Number.isInteger(end) || end < start) continue
    // Boundaries count code points, not UTF-16 units.
    const slice = chars.slice(start, end + 1).join('').trim()
    if (slice && !found.includes(slice)) found.push(slice)
  }
  return found
}

function parseReason(event: Record<string, unknown>, text: string): AutomodHoldReason | null {
  const reason = asString(event.reason).trim()
  if (reason === 'automod') {
    const automod = asRecord(event.automod)
    const level = Number(automod?.level)
    return {
      kind: 'automod',
      category: asString(automod?.category).trim(),
      level: Number.isFinite(level) ? level : null,
      flagged: flaggedText(text, Array.isArray(automod?.boundaries) ? automod.boundaries : []),
    }
  }
  if (reason === 'blocked_term') {
    const terms = asRecord(event.blocked_term)?.terms_found
    const boundaries = Array.isArray(terms) ? terms.map((term) => asRecord(term)?.boundary) : []
    return { kind: 'blocked_term', flagged: flaggedText(text, boundaries) }
  }
  return null
}

export function parseAutomodHold(
  event: Record<string, unknown>,
  channelLogin: string,
  roomId: string | null
): AutomodHeldMessage | null {
  const messageId = asString(event.message_id).trim()
  const user = eventUser(event)
  if (!channelLogin || !messageId || !user?.userId) return null
  const { text, emotes } = parseEventSubMessageBody(event)
  if (!text.trim()) return null

  return {
    id: automodHeldId(channelLogin, messageId),
    messageId,
    channel: channelLogin,
    roomId: roomId ?? (asString(event.broadcaster_user_id).trim() || null),
    userId: user.userId,
    userName: user.userName,
    displayName: user.displayName,
    text,
    emotes,
    badges: badgesFromEventSub(event.badges),
    receivedAt: asString(event.held_at).trim() || new Date().toISOString(),
    reason: parseReason(event, text),
    status: 'pending',
    resolvedBy: null,
  }
}

/** automod.message.update: someone approved or denied it, or it timed out. */
export function parseAutomodUpdate(
  event: Record<string, unknown>
): { messageId: string; status: Exclude<AutomodHeldStatus, 'pending'>; moderator: TwitchNoticeActor | null } | null {
  const messageId = asString(event.message_id).trim()
  const status = parseStatus(event.status)
  if (!messageId || !status || status === 'pending') return null
  const moderator = eventUser(event, 'moderator_user')
  return { messageId, status, moderator: moderator ? { ...moderator, color: null } : null }
}

/** channel.chat.user_message_hold / _update: about the signed-in user's own message. */
export function parseOwnHeldMessage(
  event: Record<string, unknown>
): { messageId: string; status: AutomodHeldStatus | null } | null {
  const messageId = asString(event.message_id).trim()
  if (!messageId) return null
  return { messageId, status: parseStatus(event.status) }
}

export function ownHeldNoticeId(channelLogin: string, messageId: string) {
  return `${channelLogin}:automod:held:${messageId}`
}

export const OWN_HELD_NOTICE = 'Your message was held for review by AutoMod.'

/** What happened to the user's own held message, as a line in chat. */
export function ownHeldResultMessage(
  channelLogin: string,
  roomId: string | null,
  messageId: string,
  status: AutomodHeldStatus,
  receivedAt: string
): TwitchSystemMessage | null {
  const text =
    status === 'approved'
      ? 'Your message was approved and sent.'
      : status === 'denied'
        ? 'Your message was denied by a moderator.'
        : status === 'expired'
          ? 'Your held message expired without a review.'
          : null
  if (!text) return null
  return {
    id: `${channelLogin}:eventsub:automod_self:${messageId}:${status}`,
    channel: channelLogin,
    roomId,
    text,
    headline: text,
    details: null,
    receivedAt: receivedAt || new Date().toISOString(),
    event: 'mod_action',
    level: 'info',
    accentColor: null,
    ...EMPTY_SYSTEM_MESSAGE_META,
  }
}

const CATEGORY_LABELS: Record<string, string> = {
  disability: 'Disability',
  sexwords: 'Sex-based terms',
  misogyny: 'Misogyny',
  homophobia: 'Sexuality, sex or gender',
  sexuality: 'Sexuality, sex or gender',
  racism: 'Race, ethnicity or religion',
  race: 'Race, ethnicity or religion',
  aggression: 'Aggression',
  aggressive: 'Aggression',
  hostility: 'Hostility',
  bullying: 'Bullying',
  profanity: 'Swearing',
  swearing: 'Swearing',
}

export function automodCategoryLabel(category: string) {
  const key = category.trim().toLowerCase()
  if (!key) return 'AutoMod'
  return CATEGORY_LABELS[key] ?? key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, ' ')
}
