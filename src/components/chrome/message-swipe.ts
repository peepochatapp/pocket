import { createContext, useContext } from 'react'
import type { SharedValue } from 'react-native-reanimated'

export const SWIPE_REPLY_DISTANCE = 64
export const SWIPE_REPLY_MAX = 88
export const SWIPE_HINT_SIZE = 40

export type SwipeReplyHandler = {
  begin: () => boolean
  end: (commit: boolean) => void
  cancel: () => void
}

export type SwipeReplyTarget = {
  claim: (handler: SwipeReplyHandler) => void
  release: (handler: SwipeReplyHandler) => void
  begin: () => boolean
  end: (commit: boolean) => void
}

export function createSwipeReplyTarget(): SwipeReplyTarget {
  let current: SwipeReplyHandler | null = null
  return {
    claim: (handler) => {
      if (current === handler) return
      current?.cancel()
      current = handler
    },
    release: (handler) => {
      if (current === handler) current = null
    },
    begin: () => current?.begin() ?? false,
    end: (commit) => current?.end(commit),
  }
}

export type SwipeRowStore = {
  get: () => string | null
  set: (id: string | null) => void
  subscribe: (listener: () => void) => () => void
}

export function createSwipeRowStore(): SwipeRowStore {
  let current: string | null = null
  const listeners = new Set<() => void>()
  return {
    get: () => current,
    set: (id) => {
      if (id === current) return
      current = id
      for (const listener of listeners) listener()
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export type MessageSwipe = {
  offset: SharedValue<number>
  eligible: SharedValue<boolean>
} & Pick<SwipeReplyTarget, 'claim' | 'release'>

const MessageSwipeContext = createContext<MessageSwipe | null>(null)

export const MessageSwipeProvider = MessageSwipeContext.Provider

export function useMessageSwipe(): MessageSwipe | null {
  return useContext(MessageSwipeContext)
}
