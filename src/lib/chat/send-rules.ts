import type { TwitchSystemMessage } from '@/lib/twitch/twitch-chat'

// Twitch's limits for normal chatters, as Peepochat enforces them: one message
// per second per channel, 20 per 30 seconds overall. Mods, VIPs and the
// broadcaster get 100 per 30 seconds in their channel.
const WINDOW_MS = 30_000
const GLOBAL_LIMIT = 20
const PRIVILEGED_CHANNEL_LIMIT = 100
const MIN_INTERVAL_MS = 1_000

export type RateLimitResult = 'ok' | 'too_fast' | 'too_many'

export const RATE_LIMIT_MESSAGES = {
  too_fast: "You're sending messages too fast.",
  too_many: "You're sending too many messages, wait for a while and try again.",
} as const

export class ChatRateLimiter {
  private global: number[] = []
  private perChannel = new Map<string, number[]>()

  check(channel: string, privileged: boolean, now = Date.now()): RateLimitResult {
    prune(this.global, now)
    const channelSends = this.perChannel.get(channel) ?? []
    prune(channelSends, now)

    if (!privileged) {
      const last = channelSends.at(-1) ?? 0
      if (now - last < MIN_INTERVAL_MS) return 'too_fast'
      return this.global.length >= GLOBAL_LIMIT ? 'too_many' : 'ok'
    }

    if (channelSends.length >= PRIVILEGED_CHANNEL_LIMIT) return 'too_many'
    if (channelSends.length < GLOBAL_LIMIT && this.global.length >= GLOBAL_LIMIT) return 'too_many'
    return 'ok'
  }

  record(channel: string, now = Date.now()) {
    this.global.push(now)
    const channelSends = this.perChannel.get(channel) ?? []
    channelSends.push(now)
    this.perChannel.set(channel, channelSends)
  }

  /** Twitch rejected the last message, so it doesn't count. */
  unrecordLast(channel: string) {
    this.global.pop()
    const channelSends = this.perChannel.get(channel)
    channelSends?.pop()
    if (channelSends?.length === 0) this.perChannel.delete(channel)
  }
}

function prune(times: number[], now: number) {
  while (times.length > 0 && times[0]! < now - WINDOW_MS) times.shift()
}

// ---------- notices about our own messages ----------

export type SendBlock = {
  kind: 'ban' | 'timeout'
  message: string
  /** When a timeout ends; null for bans and unknown lengths. */
  expiresAt: number | null
}

function timeoutSeconds(message: TwitchSystemMessage): number | null {
  if (message.banDurationSeconds && message.banDurationSeconds > 0) return message.banDurationSeconds
  const match = message.text.match(/timed out for (\d+) (?:more )?seconds/i)
  const seconds = match ? Number.parseInt(match[1]!, 10) : NaN
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null
}

/** A NOTICE saying we're banned or timed out in the channel. */
export function classifySendBlock(message: TwitchSystemMessage): SendBlock | null {
  const msgId = message.msgId ?? ''
  const lower = message.text.toLowerCase()
  if (msgId === 'msg_banned' || lower.includes('permanently banned')) {
    return { kind: 'ban', message: message.text, expiresAt: null }
  }
  if (msgId === 'msg_timedout' || lower.includes('timed out')) {
    const seconds = timeoutSeconds(message)
    return { kind: 'timeout', message: message.text, expiresAt: seconds ? Date.now() + seconds * 1000 : null }
  }
  return null
}

/** Twitch dropped a message we sent (slow mode, duplicate, emote-only, ...). */
export function isSendRejection(message: TwitchSystemMessage): boolean {
  return classifySendBlock(message) !== null || (message.msgId ?? '').startsWith('msg_')
}

export function selfTimeoutMessage(seconds: number) {
  return `You are timed out for ${Math.floor(seconds)} seconds.`
}

export const SELF_BAN_MESSAGE = 'You are permanently banned from talking in this channel.'
