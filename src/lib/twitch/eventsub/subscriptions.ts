import type { TwitchAccount } from '@/lib/peepochat/config'

import type { EventSubDesiredSubscription } from './client'

export type EventSubChannel = {
  login: string
  roomId: string
  /** Broadcaster or moderator here. */
  canModerate: boolean
}

function has(account: TwitchAccount, ...scopes: string[]) {
  return scopes.some((scope) => account.scopes.includes(scope))
}

// channel.moderate v2 only fires when the token has a read or manage scope for every kind of action.
function canReadChannelModerate(account: TwitchAccount) {
  return (
    has(account, 'moderator:read:blocked_terms', 'moderator:manage:blocked_terms') &&
    has(account, 'moderator:read:chat_settings', 'moderator:manage:chat_settings') &&
    has(account, 'moderator:read:unban_requests', 'moderator:manage:unban_requests') &&
    has(account, 'moderator:read:banned_users', 'moderator:manage:banned_users') &&
    has(account, 'moderator:read:chat_messages', 'moderator:manage:chat_messages') &&
    has(account, 'moderator:read:moderators') &&
    has(account, 'moderator:read:vips') &&
    has(account, 'moderator:read:warnings', 'moderator:manage:warnings')
  )
}

/**
 * Everything here is conditioned on the signed-in user (user_id or
 * moderator_user_id), so Twitch counts it as cost 0 and any number of
 * channels fit in one socket. Same policy as Peepochat.
 */
export function buildEventSubSubscriptions({
  account,
  channels,
  showSuspiciousActivity,
}: {
  account: TwitchAccount
  channels: EventSubChannel[]
  showSuspiciousActivity: boolean
}): EventSubDesiredSubscription[] {
  const out: EventSubDesiredSubscription[] = []
  const moderate = canReadChannelModerate(account)
  for (const { login, roomId, canModerate } of channels) {
    const asUser = { broadcaster_user_id: roomId, user_id: account.id }
    const asModerator = { broadcaster_user_id: roomId, moderator_user_id: account.id }
    const add = (type: string, version: string, condition: Record<string, string>) =>
      out.push({ type, version, condition, channelLogin: login })

    if (has(account, 'user:read:chat')) {
      add('channel.chat.user_message_hold', '1', asUser)
      add('channel.chat.user_message_update', '1', asUser)
    }
    if (!canModerate) continue
    if (moderate) add('channel.moderate', '2', asModerator)
    if (has(account, 'moderator:manage:automod')) {
      add('automod.message.hold', '2', asModerator)
      add('automod.message.update', '2', asModerator)
    }
    if (showSuspiciousActivity && has(account, 'moderator:read:suspicious_users')) {
      add('channel.suspicious_user.message', '1', asModerator)
      add('channel.suspicious_user.update', '1', asModerator)
    }
  }
  return out
}
