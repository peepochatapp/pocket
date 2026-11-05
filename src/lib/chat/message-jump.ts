import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'

const REQUEST_TTL_MS = 3000

export type ChatMessageJumpRequest = {
  id: number
  channelLogin: string
  messageId: string
  requestedAt: number
}

let nextId = 1
let pending: ChatMessageJumpRequest | null = null
const listeners = new Set<() => void>()

export function requestChatMessageJump(channelLogin: string, messageId: string) {
  pending = {
    id: nextId++,
    channelLogin: normalizeChannelLogin(channelLogin),
    messageId,
    requestedAt: Date.now(),
  }
  for (const listener of listeners) listener()
}

export function subscribeToChatMessageJumps(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function takeChatMessageJump(channelLogin: string): ChatMessageJumpRequest | null {
  const request = pending
  if (!request) return null
  if (Date.now() - request.requestedAt > REQUEST_TTL_MS) {
    pending = null
    return null
  }
  if (request.channelLogin !== normalizeChannelLogin(channelLogin)) return null
  pending = null
  return request
}
