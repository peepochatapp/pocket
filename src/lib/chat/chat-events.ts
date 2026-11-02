import type { TwitchLiveStream } from '@/lib/twitch/twitch-api'
import type { TwitchChatMessage } from '@/lib/twitch/twitch-chat'

/** Rule id Peepochat uses for "ping on username mention". */
export const USERNAME_MENTION_RULE_ID = '__username-mention__'

/** The ping rule a message matched. */
export type PingMatch = {
  ruleId: string
  /** The rule's regex source, or the user's login for a username mention. */
  pattern: string
  /** Whether this rule asks for a system notification. */
  notify: boolean
}

/** Things worth a notification; the notification center listens to these. */
export type ChatMentionEvent = {
  channel: string
  message: TwitchChatMessage
  ping: PingMatch
  /**
   * `live` arrived over the socket; `gap` was missed while disconnected and
   * filled in afterwards; `history` came with recent messages on join.
   */
  source: 'live' | 'gap' | 'history'
  /** Pocket wasn't on screen when it arrived. */
  inBackground: boolean
  /** The channel open in Pocket at the time. */
  activeChannel: string
}

export type ChatLiveEvent = {
  channel: string
  stream: TwitchLiveStream
  inBackground: boolean
}

export type ChatReadEvent = {
  channel: string
}

export type ChatEventMap = {
  /** Someone mentioned the user, or a custom ping matched. Never the user's own messages. */
  mention: ChatMentionEvent
  /** A channel went from offline to live. Channels already live at startup don't fire. */
  live: ChatLiveEvent
  /** The user looked at a channel (opened it, came back to it, or marked it read). */
  read: ChatReadEvent
}

type Listener<T> = (event: T) => void

export class TypedEmitter<Events extends Record<string, unknown>> {
  private listeners = new Map<keyof Events, Set<Listener<never>>>()

  on<K extends keyof Events>(type: K, listener: Listener<Events[K]>): () => void {
    let set = this.listeners.get(type)
    if (!set) {
      set = new Set()
      this.listeners.set(type, set)
    }
    set.add(listener as Listener<never>)
    return () => {
      set.delete(listener as Listener<never>)
    }
  }

  emit<K extends keyof Events>(type: K, event: Events[K]) {
    const set = this.listeners.get(type)
    if (!set) return
    for (const listener of set) {
      try {
        ;(listener as Listener<Events[K]>)(event)
      } catch {
        // One broken listener shouldn't stop chat.
      }
    }
  }
}

export const chatEvents = new TypedEmitter<ChatEventMap>()
