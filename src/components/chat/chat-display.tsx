import {
  createContext,
  useContext,
  useMemo,
  useSyncExternalStore,
  type PropsWithChildren,
} from 'react'

import { ChatMetrics } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { usePerformance } from '@/context/performance-context'
import { smallBadgeUrl, smallEmoteUrl, type EmoteEntry } from '@/lib/emotes/emotes'
import {
  chatFontStyles,
  OUTFIT_FONTS,
  resolveChatFont,
  type ChatFonts,
} from '@/lib/fonts/chat-font'
import {
  CHAT_EMOTE_SCALE_DEFAULT,
  CHAT_FONT_SIZE_DEFAULT,
  type DeletedMessagesBehavior,
  type GifMessageAppearance,
  type MessageTimestampFormat,
} from '@/lib/peepochat/config'
import { blockedUsers, isBlockedIn } from '@/lib/twitch/blocked-users'

export type BlockedCheck = (
  userId: string | null | undefined,
  login: string | null | undefined,
) => boolean

export type ChatDisplay = {
  timestampFormat: MessageTimestampFormat
  alternatingRows: boolean
  separators: boolean
  fontSize: number
  fonts: ChatFonts
  emoteSize: number
  lineHeight: number
  emoteLineHeight: number
  badgeSize: number
  twitchBadges: boolean
  memberBadges: boolean
  gifAppearance: GifMessageAppearance
  gifHeight: number
  highlightPings: boolean
  deletedMessages: DeletedMessagesBehavior
  nicknames: ReadonlyMap<string, string>
  blocked: BlockedCheck | null
  animateEmotes: boolean
  smallEmotes: boolean
  reduceMotion: boolean
  readableUsernames: boolean
}

const GIF_HEIGHT_PER_EMOTE = 5

const LINE_HEIGHT_EM = 1.35
const PEEPOCHAT_LINE_HEIGHT_EM = 1.25
const NOMINAL_EMOTE_OVERFLOW =
  ChatMetrics.emoteSize - ChatMetrics.fontSize * PEEPOCHAT_LINE_HEIGHT_EM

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
  readableUsernames: true,
}

const ChatDisplayContext = createContext<ChatDisplay>(DEFAULT_DISPLAY)

export function ChatDisplayProvider({ children }: PropsWithChildren) {
  const { config } = usePeepochat()
  const { appearance, chat, highlights, nicknames } = config
  const { animateEmotes, smallEmotes, reduceMotion } = usePerformance()
  const blockList = useSyncExternalStore(blockedUsers.subscribe, blockedUsers.getSnapshot)
  const hideBlocked = chat.hideBlockedUsers
  const blocked = useMemo<BlockedCheck | null>(
    () =>
      hideBlocked && (blockList.ids.size > 0 || blockList.logins.size > 0)
        ? (userId, login) => isBlockedIn(blockList, userId, login)
        : null,
    [blockList, hideBlocked],
  )

  const nicknameMap = useMemo(
    () => new Map(nicknames.entries.map((entry) => [entry.login, entry.nickname])),
    [nicknames.entries],
  )

  const fonts = chatFontStyles(resolveChatFont(chat.fontFamily) ?? { kind: 'outfit' })
  const emoteSize = Math.round((ChatMetrics.emoteSize * chat.emoteScale) / CHAT_EMOTE_SCALE_DEFAULT)

  const value = useMemo<ChatDisplay>(
    () => ({
      timestampFormat: chat.messageTimestampFormat,
      alternatingRows: chat.alternatingRowBackgrounds,
      separators: chat.messageSeparators,
      fontSize: chat.fontSizePx,
      fonts,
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
      readableUsernames: appearance.readableUsernameColors,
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
      appearance.readableUsernameColors,
    ],
  )

  return <ChatDisplayContext.Provider value={value}>{children}</ChatDisplayContext.Provider>
}

export function ChatDisplayOverride({
  value,
  children,
}: PropsWithChildren<{ value: ChatDisplay }>) {
  return <ChatDisplayContext.Provider value={value}>{children}</ChatDisplayContext.Provider>
}

function chatLineHeight(fontSize: number) {
  return Math.round(fontSize * LINE_HEIGHT_EM)
}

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

export function inlineFit(size: number, fontSize: number): { slot: number; top: number } {
  const slot = Math.round(fontSize * SLOT_EM)
  return { slot, top: Math.round(slot - fontSize * CENTER_EM - size / 2) }
}

export function useChatDisplay() {
  return useContext(ChatDisplayContext)
}

export function emoteSource(
  emote: Pick<EmoteEntry, 'provider' | 'url'>,
  display: ChatDisplay,
): string {
  return display.smallEmotes ? smallEmoteUrl(emote) : emote.url
}

export function badgeSource(url: string, display: ChatDisplay): string {
  return display.smallEmotes ? smallBadgeUrl(url) : url
}

export function formatTimestamp(iso: string, format: MessageTimestampFormat): string | null {
  if (format === 'none') return null
  const date = new Date(iso)
  const minutes = String(date.getMinutes()).padStart(2, '0')
  const hours = date.getHours()
  if (format === '24-hour') return `${String(hours).padStart(2, '0')}:${minutes}`
  const twelve = hours % 12 || 12
  return format === '12-hour'
    ? `${twelve}:${minutes}`
    : `${twelve}:${minutes} ${hours < 12 ? 'AM' : 'PM'}`
}

const sentDateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' })

export function formatSentAt(iso: string, format: MessageTimestampFormat): string | null {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  const twelveHour = format === '12-hour' || format === '12-hour-meridiem'
  const time = formatTimestamp(iso, twelveHour ? '12-hour-meridiem' : '24-hour')
  return `Sent at ${time} on ${sentDateFormat.format(date)}`
}
