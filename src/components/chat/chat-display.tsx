import { createContext, useContext, useMemo, useSyncExternalStore, type PropsWithChildren } from 'react'

import { ChatMetrics } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { usePerformance } from '@/context/performance-context'
import { smallBadgeUrl, smallEmoteUrl, type EmoteEntry } from '@/lib/emotes/emotes'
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
  /** Height of every chat text line. */
  lineHeight: number
  /** Line height for messages with emotes: the same, unless emotes are scaled up a lot. */
  emoteLineHeight: number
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
  /** Off: animated emotes, badges and GIFs stay on their first frame. */
  animateEmotes: boolean
  /** Load 1x emote and badge images instead of 2x. */
  smallEmotes: boolean
  /** Skip the jump highlight's fade. */
  reduceMotion: boolean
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
  lineHeight: chatLineHeight(ChatMetrics.fontSize),
  emoteLineHeight: chatLineHeight(ChatMetrics.fontSize),
  badgeSize: ChatMetrics.badgeSize,
  twitchBadges: true,
  memberBadges: true,
  gifAppearance: 'display',
  gifHeight: GIF_HEIGHT_PER_EMOTE * ChatMetrics.emoteSize,
  highlightPings: true,
  deletedMessages: 'strikethrough',
  nicknames: new Map(),
  blocked: null,
  animateEmotes: true,
  smallEmotes: false,
  reduceMotion: false,
}

const ChatDisplayContext = createContext<ChatDisplay>(DEFAULT_DISPLAY)

export function ChatDisplayProvider({ children }: PropsWithChildren) {
  const { config } = usePeepochat()
  const { chat, highlights, nicknames } = config
  const { animateEmotes, smallEmotes, reduceMotion } = usePerformance()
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
      lineHeight: chatLineHeight(chat.fontSizePx),
      emoteLineHeight: emoteLineHeight(emoteSize, chat.fontSizePx),
      badgeSize: Math.round((ChatMetrics.badgeSize * chat.fontSizePx) / CHAT_FONT_SIZE_DEFAULT),
      twitchBadges: chat.badges.twitchEnabled,
      memberBadges: chat.badges.owoMemberEnabled,
      gifAppearance: chat.gifMessageAppearance,
      gifHeight: GIF_HEIGHT_PER_EMOTE * emoteSize,
      highlightPings: highlights.highlightPingedMessages,
      deletedMessages: chat.deletedMessagesBehavior,
      nicknames: nicknameMap,
      blocked,
      animateEmotes,
      smallEmotes,
      reduceMotion,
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
      animateEmotes,
      smallEmotes,
      reduceMotion,
    ]
  )

  return <ChatDisplayContext.Provider value={value}>{children}</ChatDisplayContext.Provider>
}

// A little roomier than Peepochat's 1.25, which is about Outfit's natural height.
const LINE_HEIGHT_EM = 1.35
// Peepochat's line height. Emotes spill past it by up to this much (28px
// emotes on 14px text) before lines start to grow.
const PEEPOCHAT_LINE_HEIGHT_EM = 1.25
const NOMINAL_EMOTE_OVERFLOW = ChatMetrics.emoteSize - ChatMetrics.fontSize * PEEPOCHAT_LINE_HEIGHT_EM

function chatLineHeight(fontSize: number) {
  return Math.round(fontSize * LINE_HEIGHT_EM)
}

/**
 * Peepochat's emote margin cap: past the nominal overflow, lines grow toward
 * the emote's full height, reaching it at twice the nominal overflow.
 */
function emoteLineHeight(emoteSize: number, fontSize: number) {
  const base = fontSize * PEEPOCHAT_LINE_HEIGHT_EM
  const overflow = emoteSize - base
  const t = Math.min(1, Math.max(0, overflow - NOMINAL_EMOTE_OVERFLOW) / NOMINAL_EMOTE_OVERFLOW)
  return Math.max(chatLineHeight(fontSize), Math.round(base + Math.max(0, overflow) * t))
}

// An inline view inside <Text> sits on the baseline, and the line grows to
// hold its full height (with a fixed lineHeight, it shifts the baseline
// instead). So emotes and badges take a slot shorter than the font's ascent
// and draw past it, centered on the text, like Peepochat's negative margins.
// Lines with and without them then come out the same.
const SLOT_EM = 0.8
const CENTER_EM = 0.3

/** Where an inline item of `size` goes: the `slot` height it takes on the line, and its `top` within that slot. */
export function inlineFit(size: number, fontSize: number): { slot: number; top: number } {
  const slot = Math.round(fontSize * SLOT_EM)
  return { slot, top: Math.round(slot - fontSize * CENTER_EM - size / 2) }
}

export function useChatDisplay() {
  return useContext(ChatDisplayContext)
}

/** The image to load for an emote, at the size the performance settings ask for. */
export function emoteSource(emote: Pick<EmoteEntry, 'provider' | 'url'>, display: ChatDisplay): string {
  return display.smallEmotes ? smallEmoteUrl(emote) : emote.url
}

export function badgeSource(url: string, display: ChatDisplay): string {
  return display.smallEmotes ? smallBadgeUrl(url) : url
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
