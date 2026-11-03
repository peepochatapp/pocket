import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'

/**
 * Asks the app shell to open search for one user's messages in one channel,
 * from user cards wherever they're shown.
 */

export type UserSearchRequest = { channel: string; login: string }

const listeners = new Set<(request: UserSearchRequest) => void>()

export function requestUserSearch(channel: string, login: string) {
  const request = { channel: normalizeChannelLogin(channel), login: login.toLowerCase() }
  for (const listener of listeners) listener(request)
}

export function onUserSearchRequest(listener: (request: UserSearchRequest) => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
