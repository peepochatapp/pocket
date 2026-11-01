import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'

import { usePeepochat } from '@/context/peepochat-context'
import { chatStore, type ChatMeta, type ChatRow, type ChatStoreOptions } from '@/lib/chat/chat-store'

/** Keeps the chat store in sync with config. Mount once inside the app shell. */
export function useChatSession() {
  const { account, channels, activeChannelLogin, config } = usePeepochat()
  const { chat, highlights } = config
  const maxRows = chat.maxLiveMessagesPerChannel

  const options = useMemo<ChatStoreOptions>(
    () => ({
      recentMessages: chat.recentMessagesEnabled,
      clearChat: chat.clearChatWhenInstructed,
      providers: {
        bttv: chat.emotes.bttvEnabled,
        ffz: chat.emotes.ffzEnabled,
        '7tv': chat.emotes.seventvEnabled,
      },
      zeroWidth: chat.emotes.zeroWidthEmotesEnabled,
      mentionPings: highlights.pingOnUsernameMention,
      pingRules: highlights.pings,
    }),
    [
      chat.recentMessagesEnabled,
      chat.clearChatWhenInstructed,
      chat.emotes.bttvEnabled,
      chat.emotes.ffzEnabled,
      chat.emotes.seventvEnabled,
      chat.emotes.zeroWidthEmotesEnabled,
      highlights.pingOnUsernameMention,
      highlights.pings,
    ]
  )

  useEffect(() => {
    chatStore.configure({
      channels: channels.map((channel) => channel.login),
      account,
      maxRows,
      options,
    })
  }, [account, channels, maxRows, options])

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
