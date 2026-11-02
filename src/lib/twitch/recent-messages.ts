import { fetchJson } from '@/lib/emotes/emotes'
import { HttpError } from '@/lib/net/http'
import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'
import { parseIrcPrivmsg, type TwitchChatMessage } from '@/lib/twitch/twitch-chat'

const RECENT_MESSAGES_BASE =
  'https://recent-messages.robotty.de/api/v2/recent-messages'

// Same wording as Peepochat.
export const RECENT_MESSAGES_UNAVAILABLE_TEXT = "Recent chat history isn't available for this channel."
export const RECENT_MESSAGES_ERROR_TEXT = "Couldn't load recent messages right now."

export type RecentMessagesOutcome =
  | { status: 'success'; messages: TwitchChatMessage[] }
  /** The service won't serve this channel (opted out, banned, invalid login). */
  | { status: 'unavailable' }
  /** The service is down or unreachable. */
  | { status: 'error'; message: string }

function isDeletedLine(raw: string) {
  const tagsEnd = raw.indexOf(' ')
  if (!raw.startsWith('@') || tagsEnd === -1) return false
  return /(?:^|;)rm-deleted=1(?:;|$)/.test(raw.slice(1, tagsEnd))
}

/**
 * Recent chat history from recent-messages.robotty.de (same source Peepochat
 * uses), so a channel isn't empty when you open it.
 */
export async function fetchRecentMessages(
  channelLogin: string,
  limit: number
): Promise<RecentMessagesOutcome> {
  const login = normalizeChannelLogin(channelLogin)
  if (!login) return { status: 'success', messages: [] }

  const url = `${RECENT_MESSAGES_BASE}/${encodeURIComponent(login)}?limit=${limit}&hide_moderated_messages=true`
  let payload: { messages?: string[]; error?: string | null }
  try {
    payload = await fetchJson(url)
  } catch (error) {
    if (error instanceof HttpError && (error.status === 400 || error.status === 403)) {
      return { status: 'unavailable' }
    }
    return { status: 'error', message: error instanceof Error ? error.message : 'Request failed' }
  }
  if (payload.error) return { status: 'unavailable' }

  const messages: TwitchChatMessage[] = []
  for (const line of payload.messages ?? []) {
    if (!line.includes(' PRIVMSG ') || isDeletedLine(line)) continue
    const message = parseIrcPrivmsg(line)
    if (message) messages.push(message)
  }
  return { status: 'success', messages }
}
