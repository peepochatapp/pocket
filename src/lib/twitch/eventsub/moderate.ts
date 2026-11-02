import {
  createModerateActionMessage,
  EMPTY_SYSTEM_MESSAGE_META,
  type TwitchChatMessage,
  type TwitchModerateActionKind,
  type TwitchSystemMessage,
} from '@/lib/twitch/twitch-chat'

import { asRecord, asString, badgesFromEventSub, bodyFromFragments, eventUser } from './parse'

// ---------- channel.moderate ----------

export type ModerateAction = {
  kind: TwitchModerateActionKind
  targetUserId: string | null
  targetUserName: string
}

function actionKind(action: string): TwitchModerateActionKind | null {
  switch (action.replace(/^shared_chat_/, '')) {
    case 'timeout':
      return 'timeout'
    case 'ban':
      return 'ban'
    case 'untimeout':
      return 'untimeout'
    case 'unban':
      return 'unban'
    default:
      return null
  }
}

function secondsUntil(expiresAt: string, from: string) {
  const end = Date.parse(expiresAt)
  const start = Date.parse(from)
  if (!Number.isFinite(end)) return null
  const seconds = Math.round((end - (Number.isFinite(start) ? start : Date.now())) / 1000)
  return seconds > 0 ? seconds : null
}

/**
 * Timeouts, bans and their reversals, with the moderator who did it. IRC
 * only says "x was banned", so these replace those lines.
 */
export function parseChannelModerate(
  event: Record<string, unknown>,
  channelLogin: string,
  roomId: string | null,
  messageId: string,
  timestamp: string
): { action: ModerateAction; message: TwitchSystemMessage } | null {
  const rawAction = asString(event.action).trim()
  const kind = actionKind(rawAction)
  const target = kind ? asRecord(event[rawAction]) : null
  if (!kind || !target) return null
  const targetUser = eventUser(target)
  const moderator = eventUser(event, 'moderator_user')
  if (!targetUser || !moderator) return null

  const expiresAt = asString(target.expires_at).trim()
  const message = createModerateActionMessage({
    channelLogin,
    roomId,
    action: kind,
    moderatorUserId: moderator.userId,
    moderatorUserName: moderator.userName,
    moderatorDisplayName: moderator.displayName,
    targetUserId: targetUser.userId,
    targetUserName: targetUser.userName,
    targetDisplayName: targetUser.displayName,
    banDurationSeconds: kind === 'timeout' && expiresAt ? secondsUntil(expiresAt, timestamp) : null,
    messageId,
    receivedAt: timestamp || undefined,
  })
  if (!message) return null
  return {
    action: { kind, targetUserId: targetUser.userId, targetUserName: targetUser.userName },
    message,
  }
}

// ---------- suspicious users ----------

export type SuspiciousStatus = 'monitored' | 'restricted'

function suspiciousStatus(value: unknown): SuspiciousStatus | 'none' | null {
  switch (asString(value).trim().toLowerCase()) {
    case 'active_monitoring':
      return 'monitored'
    case 'restricted':
      return 'restricted'
    case 'none':
      return 'none'
    default:
      return null
  }
}

/**
 * A message from a monitored or restricted user, as a chat message.
 * Restricted users' messages only reach moderators this way.
 */
export function parseSuspiciousMessage(
  event: Record<string, unknown>,
  channelLogin: string,
  roomId: string | null,
  timestamp: string
): { message: TwitchChatMessage; status: SuspiciousStatus } | null {
  const status = suspiciousStatus(event.low_trust_status)
  const user = eventUser(event)
  const body = asRecord(event.message)
  const messageId = asString(body?.message_id).trim()
  if (!status || status === 'none' || !user || !messageId) return null
  const parsed = bodyFromFragments(body?.fragments)
  const text = asString(body?.text) || parsed.text
  if (!text.trim()) return null

  return {
    status,
    message: {
      id: messageId,
      channel: channelLogin,
      roomId: roomId ?? (asString(event.broadcaster_user_id).trim() || null),
      userId: user.userId,
      userName: user.userName,
      displayName: user.displayName,
      text,
      color: null,
      receivedAt: timestamp || new Date().toISOString(),
      badges: badgesFromEventSub(event.badges),
      badgeInfo: [],
      emotes: parsed.emotes,
      gifs: [],
      reply: null,
      bits: parsed.bits,
      deletedAt: null,
      flags: {
        isBroadcaster: false,
        isModerator: false,
        isSubscriber: false,
        isVip: false,
        isFirst: false,
        isAction: false,
      },
    },
  }
}

/** A moderator added someone to, or removed them from, the suspicious user list. */
export function parseSuspiciousUpdate(
  event: Record<string, unknown>,
  channelLogin: string,
  roomId: string | null,
  messageId: string,
  timestamp: string
): TwitchSystemMessage | null {
  const status = suspiciousStatus(event.low_trust_status)
  const moderator = eventUser(event, 'moderator_user')
  const target = eventUser(event)
  if (!status || !moderator || !target) return null

  const text =
    status === 'monitored'
      ? `${moderator.displayName} added ${target.displayName} as a monitored suspicious chatter.`
      : status === 'restricted'
        ? `${moderator.displayName} added ${target.displayName} as a restricted suspicious chatter.`
        : `${moderator.displayName} removed ${target.displayName} from the suspicious user list.`
  const receivedAt = timestamp || new Date().toISOString()
  return {
    id: `${channelLogin}:eventsub:mod_action:suspicious_update:${messageId || `${target.userName}:${receivedAt}`}`,
    channel: channelLogin,
    roomId,
    text,
    headline: text,
    details: null,
    receivedAt,
    event: 'mod_action',
    level: 'info',
    accentColor: null,
    ...EMPTY_SYSTEM_MESSAGE_META,
    modActionKind:
      status === 'monitored'
        ? 'suspicious_monitored'
        : status === 'restricted'
          ? 'suspicious_restricted'
          : 'suspicious_removed',
    actor: { ...moderator, color: null },
    target: { ...target, color: null },
  }
}
