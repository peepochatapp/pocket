import { useEffect, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'

import { usePeepochat } from '@/context/peepochat-context'
import { chatStore, type ChatMeta, type ChatRow } from '@/lib/chat/chat-store'

/** Keeps the chat store in sync with config. Mount once inside the app shell. */
export function useChatSession() {
  const { account, channels, activeChannelLogin, config } = usePeepochat()
  const maxRows = config.chat.maxLiveMessagesPerChannel

  useEffect(() => {
    chatStore.configure({
      channels: channels.map((channel) => channel.login),
      account,
      maxRows,
    })
  }, [account, channels, maxRows])

  useEffect(() => {
    chatStore.setActiveChannel(activeChannelLogin)
  }, [activeChannelLogin])

  // Leaving the app shell (sign-out) should drop the Twitch connections.
  useEffect(() => {
    return () => {
      chatStore.disconnect()
    }
  }, [])

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') chatStore.resume()
    })
    return () => subscription.remove()
  }, [])
}

export function useChatRows(login: string): ChatRow[] {
  return useSyncExternalStore(
    (listener) => chatStore.subscribeRoom(login, listener),
    () => chatStore.getRows(login)
  )
}

export function useChatMeta(): ChatMeta {
  return useSyncExternalStore(chatStore.subscribeMeta, chatStore.getMeta)
}
