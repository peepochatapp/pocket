import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'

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
