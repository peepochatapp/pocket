import { createContext, useContext, useMemo, type PropsWithChildren } from 'react'

import { ChatMetrics } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import {
  CHAT_EMOTE_SCALE_DEFAULT,
  CHAT_FONT_SIZE_DEFAULT,
  type DeletedMessagesBehavior,
  type MessageTimestampFormat,
} from '@/lib/peepochat/config'

/** How chat rows look. Read through context so memoized rows still update. */
export type ChatDisplay = {
  timestampFormat: MessageTimestampFormat
  alternatingRows: boolean
  separators: boolean
  fontSize: number
  emoteSize: number
  badgeSize: number
  twitchBadges: boolean
  highlightPings: boolean
  deletedMessages: DeletedMessagesBehavior
  /** Login to nickname. */
  nicknames: ReadonlyMap<string, string>
}

const DEFAULT_DISPLAY: ChatDisplay = {
  timestampFormat: '24-hour',
  alternatingRows: false,
  separators: false,
  fontSize: ChatMetrics.fontSize,
  emoteSize: ChatMetrics.emoteSize,
  badgeSize: ChatMetrics.badgeSize,
  twitchBadges: true,
  highlightPings: true,
  deletedMessages: 'strikethrough',
  nicknames: new Map(),
}

const ChatDisplayContext = createContext<ChatDisplay>(DEFAULT_DISPLAY)

export function ChatDisplayProvider({ children }: PropsWithChildren) {
  const { config } = usePeepochat()
  const { chat, highlights, nicknames } = config

  const nicknameMap = useMemo(
    () => new Map(nicknames.entries.map((entry) => [entry.login, entry.nickname])),
    [nicknames.entries]
  )

  const value = useMemo<ChatDisplay>(
    () => ({
      timestampFormat: chat.messageTimestampFormat,
      alternatingRows: chat.alternatingRowBackgrounds,
      separators: chat.messageSeparators,
      fontSize: chat.fontSizePx,
      // Sizes scale from Pocket's defaults, so 100% matches the old look.
      emoteSize: Math.round((ChatMetrics.emoteSize * chat.emoteScale) / CHAT_EMOTE_SCALE_DEFAULT),
      badgeSize: Math.round((ChatMetrics.badgeSize * chat.fontSizePx) / CHAT_FONT_SIZE_DEFAULT),
      twitchBadges: chat.badges.twitchEnabled,
      highlightPings: highlights.highlightPingedMessages,
      deletedMessages: chat.deletedMessagesBehavior,
      nicknames: nicknameMap,
    }),
    [
      chat.messageTimestampFormat,
      chat.alternatingRowBackgrounds,
      chat.messageSeparators,
      chat.fontSizePx,
      chat.emoteScale,
      chat.badges.twitchEnabled,
      chat.deletedMessagesBehavior,
      highlights.highlightPingedMessages,
      nicknameMap,
    ]
  )

  return <ChatDisplayContext.Provider value={value}>{children}</ChatDisplayContext.Provider>
}

export function useChatDisplay() {
  return useContext(ChatDisplayContext)
}

/** Null when timestamps are turned off. */
export function formatTimestamp(iso: string, format: MessageTimestampFormat): string | null {
  if (format === 'none') return null
  const date = new Date(iso)
  const minutes = String(date.getMinutes()).padStart(2, '0')
  const hours = date.getHours()
  if (format === '24-hour') return `${String(hours).padStart(2, '0')}:${minutes}`
  const twelve = hours % 12 || 12
  return format === '12-hour' ? `${twelve}:${minutes}` : `${twelve}:${minutes} ${hours < 12 ? 'AM' : 'PM'}`
}
