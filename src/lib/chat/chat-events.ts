import type { TwitchLiveStream } from '@/lib/twitch/twitch-api'
import type { TwitchChatMessage } from '@/lib/twitch/twitch-chat'

export const USERNAME_MENTION_RULE_ID = '__username-mention__'

export type PingMatch = {
  ruleId: string
  pattern: string
  notify: boolean
}

export type ChatMentionEvent = {
  channel: string
  message: TwitchChatMessage
  ping: PingMatch
  source: 'live' | 'gap' | 'history'
  inBackground: boolean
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
  mention: ChatMentionEvent
  live: ChatLiveEvent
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
      } catch {}
    }
  }
}

export const chatEvents = new TypedEmitter<ChatEventMap>()
