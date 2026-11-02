import { createContext, useContext, useMemo, useSyncExternalStore, type PropsWithChildren } from 'react'

import { ChatMetrics } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { chatFontStyles, OUTFIT_FONTS, resolveChatFont, type ChatFonts } from '@/lib/fonts/chat-font'
import {
  CHAT_EMOTE_SCALE_DEFAULT,
  CHAT_FONT_SIZE_DEFAULT,
  type DeletedMessagesBehavior,
  type GifMessageAppearance,
  type MessageTimestampFormat,
} from '@/lib/peepochat/config'
import { blockedUsers, isBlockedIn } from '@/lib/twitch/blocked-users'

/** True for a user whose messages should be hidden. */
export type BlockedCheck = (userId: string | null | undefined, login: string | null | undefined) => boolean

/** How chat rows look. Read through context so memoized rows still update. */
export type ChatDisplay = {
  timestampFormat: MessageTimestampFormat
  alternatingRows: boolean
  separators: boolean
  fontSize: number
  /** The chat font, per weight. Outfit unless the user picked another. */
  fonts: ChatFonts
  emoteSize: number
  badgeSize: number
  twitchBadges: boolean
  memberBadges: boolean
  gifAppearance: GifMessageAppearance
  /** Tallest a subscriber GIF gets; scales with emotes, like Peepochat. */
  gifHeight: number
  highlightPings: boolean
  deletedMessages: DeletedMessagesBehavior
  /** Login to nickname. */
  nicknames: ReadonlyMap<string, string>
  /** Set while blocked users are hidden. */
  blocked: BlockedCheck | null
}

// Peepochat: 140px GIFs next to 28px emotes.
const GIF_HEIGHT_PER_EMOTE = 5

const DEFAULT_DISPLAY: ChatDisplay = {
  timestampFormat: '24-hour',
  alternatingRows: false,
  separators: false,
  fontSize: ChatMetrics.fontSize,
  fonts: OUTFIT_FONTS,
  emoteSize: ChatMetrics.emoteSize,
  badgeSize: ChatMetrics.badgeSize,
  twitchBadges: true,
  memberBadges: true,
  gifAppearance: 'display',
  gifHeight: GIF_HEIGHT_PER_EMOTE * ChatMetrics.emoteSize,
  highlightPings: true,
  deletedMessages: 'strikethrough',
  nicknames: new Map(),
  blocked: null,
}

const ChatDisplayContext = createContext<ChatDisplay>(DEFAULT_DISPLAY)

export function ChatDisplayProvider({ children }: PropsWithChildren) {
  const { config } = usePeepochat()
  const { chat, highlights, nicknames } = config
  const blockList = useSyncExternalStore(blockedUsers.subscribe, blockedUsers.getSnapshot)
  const hideBlocked = chat.hideBlockedUsers
  const blocked = useMemo<BlockedCheck | null>(
    () =>
      hideBlocked && (blockList.ids.size > 0 || blockList.logins.size > 0)
        ? (userId, login) => isBlockedIn(blockList, userId, login)
        : null,
    [blockList, hideBlocked]
  )

  const nicknameMap = useMemo(
    () => new Map(nicknames.entries.map((entry) => [entry.login, entry.nickname])),
    [nicknames.entries]
  )

  // A font this device doesn't have falls back to Outfit.
  const fonts = chatFontStyles(resolveChatFont(chat.fontFamily) ?? { kind: 'outfit' })
  const emoteSize = Math.round((ChatMetrics.emoteSize * chat.emoteScale) / CHAT_EMOTE_SCALE_DEFAULT)

  const value = useMemo<ChatDisplay>(
    () => ({
      timestampFormat: chat.messageTimestampFormat,
      alternatingRows: chat.alternatingRowBackgrounds,
      separators: chat.messageSeparators,
      fontSize: chat.fontSizePx,
      fonts,
      // Sizes scale from Pocket's defaults, so 100% matches the old look.
      emoteSize,
      badgeSize: Math.round((ChatMetrics.badgeSize * chat.fontSizePx) / CHAT_FONT_SIZE_DEFAULT),
      twitchBadges: chat.badges.twitchEnabled,
      memberBadges: chat.badges.owoMemberEnabled,
      gifAppearance: chat.gifMessageAppearance,
      gifHeight: GIF_HEIGHT_PER_EMOTE * emoteSize,
      highlightPings: highlights.highlightPingedMessages,
      deletedMessages: chat.deletedMessagesBehavior,
      nicknames: nicknameMap,
      blocked,
    }),
    [
      chat.messageTimestampFormat,
      chat.alternatingRowBackgrounds,
      chat.messageSeparators,
      chat.fontSizePx,
      fonts,
      emoteSize,
      chat.badges.twitchEnabled,
      chat.badges.owoMemberEnabled,
      chat.gifMessageAppearance,
      chat.deletedMessagesBehavior,
      highlights.highlightPingedMessages,
      nicknameMap,
      blocked,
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
