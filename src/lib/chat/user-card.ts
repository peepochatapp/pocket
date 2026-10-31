import type { TwitchChatMessage } from '@/lib/twitch/twitch-chat'

/** Who a user card is about. Fields beyond the login are hints until Twitch answers. */
export type UserCardTarget = {
  login: string
  displayName: string
  userId: string | null
  isModerator: boolean
  isVip: boolean
}

export function userTargetFromMessage(message: TwitchChatMessage): UserCardTarget {
  return {
    login: message.userName.toLowerCase(),
    displayName: message.displayName || message.userName,
    userId: message.userId,
    isModerator: message.flags.isModerator,
    isVip: message.flags.isVip,
  }
}

export function userTargetFromLogin(login: string, displayName?: string): UserCardTarget {
  const normalized = login.trim().replace(/^@/, '').toLowerCase()
  return {
    login: normalized,
    displayName: displayName?.trim().replace(/^@/, '') || normalized,
    userId: null,
    isModerator: false,
    isVip: false,
  }
}
