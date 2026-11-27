import { createContext, useContext } from 'react'
import type { SharedValue } from 'react-native-reanimated'

export const SWIPE_REPLY_DISTANCE = 64
export const SWIPE_REPLY_MAX = 88
export const SWIPE_HINT_SIZE = 40

export type SwipeReplyHandler = {
  begin: () => boolean
  end: (commit: boolean) => void
}

export type SwipeReplyTarget = {
  setHandler: (handler: SwipeReplyHandler | null) => void
  begin: () => boolean
  end: (commit: boolean) => void
}

export function createSwipeReplyTarget(): SwipeReplyTarget {
  let current: SwipeReplyHandler | null = null
  return {
    setHandler: (handler) => {
      current = handler
    },
    begin: () => current?.begin() ?? false,
    end: (commit) => current?.end(commit),
  }
}

export type MessageSwipe = {
  offset: SharedValue<number>
  eligible: SharedValue<boolean>
  setHandler: (handler: SwipeReplyHandler | null) => void
}

const MessageSwipeContext = createContext<MessageSwipe | null>(null)

export const MessageSwipeProvider = MessageSwipeContext.Provider

export function useMessageSwipe(): MessageSwipe | null {
  return useContext(MessageSwipeContext)
}
