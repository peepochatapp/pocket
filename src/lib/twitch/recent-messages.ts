import { fetchJson } from '@/lib/emotes/emotes'
import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'
import { parseIrcPrivmsg, type TwitchChatMessage } from '@/lib/twitch/twitch-chat'

const RECENT_MESSAGES_BASE =
  'https://recent-messages.robotty.de/api/v2/recent-messages'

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
): Promise<TwitchChatMessage[]> {
  const login = normalizeChannelLogin(channelLogin)
  if (!login) return []

  const url = `${RECENT_MESSAGES_BASE}/${encodeURIComponent(login)}?limit=${limit}&hide_moderated_messages=true`
  const payload = await fetchJson<{ messages?: string[]; error?: string | null }>(url)
  if (payload.error) return []

  const messages: TwitchChatMessage[] = []
  for (const line of payload.messages ?? []) {
    if (!line.includes(' PRIVMSG ') || isDeletedLine(line)) continue
    const message = parseIrcPrivmsg(line)
    if (message) messages.push(message)
  }
  return messages
}
