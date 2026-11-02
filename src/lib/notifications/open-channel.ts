import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'

/**
 * Tapping a notification opens `peepochat://open?channel=<login>`. The router
 * hands the link to `+native-intent`, which parks the channel here for the
 * app shell to switch to.
 */

export function openChannelUrl(login: string) {
  return `peepochat://open?channel=${encodeURIComponent(login)}`
}

/** The channel in an open link, or null if it isn't one. Accepts the full URL or just its path. */
export function parseOpenChannelUrl(path: string): string | null {
  const match = /^(?:peepochat:\/\/|\/)?open\/?\?(.*)$/i.exec(path.trim())
  if (!match) return null
  const channel = new URLSearchParams(match[1]).get('channel')
  const login = channel ? normalizeChannelLogin(channel) : ''
  return login || null
}

let pending: string | null = null
const listeners = new Set<(login: string) => void>()

export function requestOpenChannel(login: string) {
  if (listeners.size === 0) {
    pending = login
    return
  }
  for (const listener of listeners) listener(login)
}

/** Runs `listener` for each request, starting with one that came in before anyone was listening. */
export function onOpenChannelRequest(listener: (login: string) => void) {
  listeners.add(listener)
  if (pending) {
    const login = pending
    pending = null
    listener(login)
  }
  return () => {
    listeners.delete(listener)
  }
}
