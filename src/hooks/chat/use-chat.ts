import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'

import { usePeepochat } from '@/context/peepochat-context'
import { usePerformance } from '@/context/performance-context'
import { chatStore, type ChatMeta, type ChatRow, type ChatStoreOptions } from '@/lib/chat/chat-store'
import type { SelfChannelRole } from '@/lib/chat/moderation'
import { CHAT_UPDATE_INTERVAL_MS, sevenTvPauseMs } from '@/lib/performance/performance'
import type { TwitchLiveStream } from '@/lib/twitch/twitch-api'

/**
 * Keeps the chat store in sync with config. Mount once at the app root, after
 * config has loaded. It lives above the screens so Android recreating the
 * activity (which unmounts React) never drops the connections: only signing
 * out does.
 */
export function useChatSession() {
  const { account, channels, activeChannelLogin, config } = usePeepochat()
  const { chat, highlights } = config
  const { chatUpdateSpeed, pauseSevenTvInBackground } = usePerformance()
  const maxRows = chat.maxLiveMessagesPerChannel
  const signedIn = Boolean(account?.accessToken)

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
      showUnlisted: chat.emotes.showUnlistedEmotes,
      liveEmoteUpdates: chat.emotes.liveEmoteUpdatesEnabled,
      mentionPings: highlights.pingOnUsernameMention,
      pingRules: highlights.pings,
      showSuspiciousActivity: chat.showSuspiciousActivity,
      hideBlockedUsers: chat.hideBlockedUsers,
      flushIntervalMs: CHAT_UPDATE_INTERVAL_MS[chatUpdateSpeed],
      sevenTvBackgroundPauseMs: sevenTvPauseMs(pauseSevenTvInBackground),
    }),
    [
      chat.recentMessagesEnabled,
      chat.clearChatWhenInstructed,
      chat.emotes.bttvEnabled,
      chat.emotes.ffzEnabled,
      chat.emotes.seventvEnabled,
      chat.emotes.zeroWidthEmotesEnabled,
      chat.emotes.showUnlistedEmotes,
      chat.emotes.liveEmoteUpdatesEnabled,
      highlights.pingOnUsernameMention,
      highlights.pings,
      chat.showSuspiciousActivity,
      chat.hideBlockedUsers,
      chatUpdateSpeed,
      pauseSevenTvInBackground,
    ]
  )

  useEffect(() => {
    if (!signedIn) {
      chatStore.signOut()
      return
    }
    chatStore.configure({
      channels: channels.map((channel) => channel.login),
      account,
      maxRows,
      options,
    })
  }, [account, channels, maxRows, options, signedIn])

  useEffect(() => {
    chatStore.setActiveChannel(activeChannelLogin)
  }, [activeChannelLogin])

  // Background mode: keep reading chat but skip rendering work while hidden.
  // On return: render from memory, verify the sockets, then fill any gap.
  useEffect(() => {
    chatStore.setForeground(AppState.currentState === 'active')
    const subscription = AppState.addEventListener('change', (state) => {
      chatStore.setForeground(state === 'active')
    })
    return () => subscription.remove()
  }, [])
}

export function useChatRows(login: string): ChatRow[] {
  // Stable per login, or React resubscribes on every render.
  const subscribe = useCallback((listener: () => void) => chatStore.subscribeRoom(login, listener), [login])
  const getSnapshot = useCallback(() => chatStore.getRows(login), [login])
  return useSyncExternalStore(subscribe, getSnapshot)
}

export function useChatMeta(): ChatMeta {
  return useSyncExternalStore(chatStore.subscribeMeta, chatStore.getMeta)
}

const getConnected = () => chatStore.getMeta().connected
const getReconnecting = () => {
  const meta = chatStore.getMeta()
  return meta.hasConnected && !meta.connected
}

/** Whether the chat reader is connected. Only re-renders when that changes. */
export function useChatConnected(): boolean {
  return useSyncExternalStore(chatStore.subscribeMeta, getConnected)
}

/** True while a connection that worked before is being re-established. */
export function useChatReconnecting(): boolean {
  return useSyncExternalStore(chatStore.subscribeMeta, getReconnecting)
}

/** The signed-in user's role in the channel, once known. Only re-renders when it changes. */
export function useChatRole(login: string): SelfChannelRole | null {
  const getSnapshot = useCallback(() => chatStore.getMeta().roles[login] ?? null, [login])
  return useSyncExternalStore(chatStore.subscribeMeta, getSnapshot)
}

/** The channel's stream while it's live, else null. Only re-renders when that changes. */
export function useLiveStream(login: string | null | undefined): TwitchLiveStream | null {
  const getSnapshot = useCallback(() => (login ? (chatStore.getMeta().live[login] ?? null) : null), [login])
  return useSyncExternalStore(chatStore.subscribeMeta, getSnapshot)
}
