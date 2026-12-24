import { Image } from 'expo-image'
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import {
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
  type TextStyle,
  type ViewStyle,
  type ViewInstance,
} from 'react-native'
import Animated, {
  Easing,
  type AnimatedStyle,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated'

import {
  badgeSource,
  formatTimestamp,
  inlineFit,
  useChatDisplay,
  type ChatDisplay,
} from '@/components/chat/chat-display'
import { EmoteImage } from '@/components/chat/emote-image'
import {
  SWIPE_HINT_SIZE,
  SWIPE_REPLY_DISTANCE,
  SWIPE_REPLY_MAX,
  type SwipeRowStore,
} from '@/components/chrome/message-swipe'
import { Icon, type IconName } from '@/components/ui/icon'
import type { MenuAnchor, TouchPoint } from '@/components/ui/popover-menu'
import { ChatMetrics, Spacing, type ThemeColors } from '@/constants/theme'
import type {
  ChatAutomodRow,
  ChatMessageRow,
  ChatNoticeRow,
  ChatRow,
  SourceChannel,
} from '@/lib/chat/chat-store'
import type { MessageToken } from '@/lib/chat/message-tokens'
import {
  userTargetFromLogin,
  userTargetFromMessage,
  type UserCardTarget,
} from '@/lib/chat/user-card'
import { usernameColor } from '@/lib/chat/username-color'
import type { EmoteEntry } from '@/lib/emotes/emotes'
import { OUTFIT_FONTS, type ChatFonts } from '@/lib/fonts/chat-font'
import { BLOCKED_USER_NAME } from '@/lib/twitch/blocked-users'
import type { GifMessageAppearance } from '@/lib/peepochat/config'
import { automodCategoryLabel, type AutomodHeldMessage } from '@/lib/twitch/eventsub/automod'
import type { TwitchNoticeActor, TwitchSystemMessage } from '@/lib/twitch/twitch-chat'

export type ChatPressHandlers = {
  onUserPress?: (target: UserCardTarget) => void
  onEmotePress?: (emote: EmoteEntry) => void
  onReplyPress?: (row: ChatMessageRow) => void
}

type RowProps = ChatPressHandlers & {
  row: ChatRow
  colors: ThemeColors
  striped?: boolean
  dimHistorical?: boolean
  timestampSlot?: ReactNode
  onLongPress?: (row: ChatMessageRow, anchor?: MenuAnchor, touch?: TouchPoint) => void
  onAutomodPress?: (row: ChatAutomodRow) => void
}

function rowChrome(
  row: ChatRow,
  display: ChatDisplay,
  colors: ThemeColors,
  stripedOverride?: boolean,
): ViewStyle | null {
  const striped = stripedOverride ?? (display.alternatingRows && (row.seq & 1) === 0)
  if (!striped && !display.separators) return null
  return {
    backgroundColor: striped ? colors.chatRowAlt : undefined,
    borderBottomWidth: display.separators ? StyleSheet.hairlineWidth : 0,
    borderBottomColor: colors.divider,
  }
}

function pingHighlighted(row: ChatMessageRow, display: ChatDisplay) {
  return row.mentionsSelf && display.highlightPings
}

function openLink(url: string) {
  void Linking.openURL(url).catch(() => {})
}

export type TextHighlight = { pattern: RegExp; style: TextStyle }

export const RowHighlightContext = createContext<TextHighlight | null>(null)

export const RowChannelContext = createContext<SourceChannel | null>(null)

export function highlightText(
  value: string,
  highlight: TextHighlight | null | undefined,
): ReactNode {
  if (!highlight || !value) return value
  const parts = value.split(highlight.pattern)
  if (parts.length === 1) return value
  return parts.map((part, index) =>
    index % 2 === 1 ? (
      <Text key={index} style={highlight.style}>
        {part}
      </Text>
    ) : (
      part
    ),
  )
}

type InlineHandlers = ChatPressHandlers & {
  onLongPress?: () => void
  gifs?: GifMessageAppearance
  highlight?: TextHighlight | null
  fonts?: ChatFonts
}

/**
 * Renders tokens as children of a single <Text>. Plain words are merged into
 * one string; emotes become inline views. Keeping a message to one text node
 * (instead of one per word) is what keeps long lists cheap to lay out.
 */
export function renderInline(
  tokens: MessageToken[],
  colors: ThemeColors,
  handlers: InlineHandlers = {},
): ReactNode[] {
  const {
    onUserPress,
    onEmotePress,
    onLongPress,
    gifs = 'links',
    highlight,
    fonts = OUTFIT_FONTS,
  } = handlers
  const children: ReactNode[] = []
  let text = ''

  const flush = () => {
    if (!text) return
    const value = highlightText(text, highlight)
    if (typeof value === 'string') children.push(value)
    else children.push(<Text key={`text-${children.length}`}>{value}</Text>)
    text = ''
  }

  const pushLink = (key: number, label: string, url: string) => {
    children.push(
      <Text
        key={key}
        style={[styles.link, { color: colors.chatLink }]}
        onPress={() => openLink(url)}
        onLongPress={onLongPress}
        suppressHighlighting
      >
        {highlightText(label, highlight)}
      </Text>,
    )
  }

  tokens.forEach((token, index) => {
    const space = index > 0 ? ' ' : ''
    switch (token.kind) {
      case 'text':
        text += space + token.text
        break
      case 'mention':
        text += space
        flush()
        children.push(
          <Text
            key={index}
            style={fonts.semiBold}
            onPress={onUserPress ? () => onUserPress(userTargetFromLogin(token.login)) : undefined}
            onLongPress={onLongPress}
            suppressHighlighting
          >
            {highlightText(token.text, highlight)}
          </Text>,
        )
        break
      case 'link':
        text += space
        flush()
        pushLink(index, token.text, token.url)
        break
      case 'gif':
        if (gifs !== 'links') break
        text += space
        flush()
        pushLink(index, token.url, token.url)
        break
      case 'cheer':
        text += space
        flush()
        children.push(
          <EmoteImage
            key={`${index}-image`}
            emote={{
              id: token.text,
              code: token.text,
              provider: 'twitch',
              url: token.url,
              aspect: 1,
            }}
          />,
          <Text key={`${index}-amount`} style={[fonts.semiBold, { color: token.color }]}>
            {token.amount}
          </Text>,
        )
        break
      case 'emote':
        text += space
        flush()
        children.push(
          <EmoteImage
            key={index}
            emote={token.emote}
            overlays={token.overlays}
            onPress={onEmotePress ? () => onEmotePress(token.emote) : undefined}
            onLongPress={onLongPress}
          />,
        )
        break
    }
  })
  flush()
  return children
}

/**
 * Leading timestamp, nested inside the line's <Text>. Nested text can't take
 * a margin, so an en space (wider than a normal one) separates it from the
 * badges and name.
 */
export function Timestamp({
  value,
  fontSize,
  colors,
}: {
  value: string | null
  fontSize: number
  colors: ThemeColors
}) {
  const channel = useContext(RowChannelContext)
  const display = useChatDisplay()
  if (!value && !channel) return null
  const text = value ? (
    <Text style={timestampStyle(fontSize, colors)}>
      {value}
      {' '}
    </Text>
  ) : null
  if (!channel) return text
  return (
    <>
      <SourceBadge source={channel} size={display.badgeSize} fontSize={fontSize} colors={colors} />
      {text}
    </>
  )
}

export function timestampStyle(fontSize: number, colors: ThemeColors): TextStyle {
  return {
    ...styles.timestamp,
    fontSize: Math.max(9, fontSize - 3),
    color: colors.chatTimestamp,
  }
}

function inlineSquare(size: number, fontSize: number, gap: number) {
  const { slot, top } = inlineFit(size, fontSize)
  return {
    slot: { width: size + gap, height: slot },
    frame: { position: 'absolute', left: 0, top, width: size, height: size },
  } as const
}

function InlineIcon({
  name,
  size,
  fontSize,
  color,
}: {
  name: IconName
  size: number
  fontSize: number
  color: string
}) {
  const { slot, frame } = inlineSquare(size, fontSize, 6)
  return (
    <View style={slot}>
      <View style={frame}>
        <Icon name={name} size={size} color={color} />
      </View>
    </View>
  )
}

type BadgeSize = { size: number; fontSize: number }

function BadgeImage({
  url,
  title,
  size,
  fontSize,
  round,
  autoplay = true,
}: BadgeSize & { url: string; title: string; round?: boolean; autoplay?: boolean }) {
  const { slot, frame } = inlineSquare(size, fontSize, 4)
  return (
    <View style={slot}>
      <Image
        source={url || undefined}
        recyclingKey={url}
        style={[frame, round && { borderRadius: size / 2 }]}
        cachePolicy="memory-disk"
        transition={0}
        autoplay={autoplay}
        accessibilityLabel={title}
      />
    </View>
  )
}

function SourceBadge({
  source,
  size,
  fontSize,
  colors,
}: BadgeSize & { source: SourceChannel; colors: ThemeColors }) {
  if (source.avatarUrl) {
    return (
      <BadgeImage
        url={source.avatarUrl}
        title={source.displayName}
        size={size}
        fontSize={fontSize}
        round
      />
    )
  }
  const { slot, frame } = inlineSquare(size, fontSize, 4)
  return (
    <View style={slot}>
      <View
        style={[frame, { borderRadius: size / 2, backgroundColor: colors.backgroundSelected }]}
        accessibilityLabel={source.displayName}
      />
    </View>
  )
}

export function badgeList(
  parts: {
    badges: ChatMessageRow['badges']
    source?: SourceChannel | null
    memberBadge?: ChatMessageRow['memberBadge']
  },
  display: ChatDisplay,
  colors: ThemeColors,
): ReactNode[] {
  const size = { size: display.badgeSize, fontSize: display.fontSize }
  const nodes: ReactNode[] = []
  if (display.twitchBadges) {
    if (parts.source)
      nodes.push(<SourceBadge key="source" source={parts.source} {...size} colors={colors} />)
    parts.badges.forEach((badge, index) =>
      nodes.push(
        <BadgeImage
          key={`${badge.url}-${index}`}
          url={badgeSource(badge.url, display)}
          title={badge.title}
          autoplay={display.animateEmotes}
          {...size}
        />,
      ),
    )
  }
  if (display.memberBadges && parts.memberBadge) {
    nodes.push(
      <BadgeImage
        key="member"
        url={parts.memberBadge.url}
        title={parts.memberBadge.title}
        autoplay={display.animateEmotes}
        {...size}
      />,
    )
  }
  return nodes
}

function GifImages({
  tokens,
  height,
  autoplay,
  onLongPress,
}: {
  tokens: MessageToken[]
  height: number
  autoplay: boolean
  onLongPress?: () => void
}) {
  const gifs = tokens.filter((token) => token.kind === 'gif')
  if (gifs.length === 0) return null
  return gifs.map((gif, index) => (
    <GifImage
      key={`${gif.id}-${index}`}
      url={gif.url}
      label={gif.text}
      height={height}
      autoplay={autoplay}
      onLongPress={onLongPress}
    />
  ))
}

function GifImage({
  url,
  label,
  height,
  autoplay,
  onLongPress,
}: {
  url: string
  label: string
  height: number
  autoplay: boolean
  onLongPress?: () => void
}) {
  const [aspect, setAspect] = useState(1)
  return (
    <Pressable
      onLongPress={onLongPress}
      style={[styles.gif, { height, aspectRatio: aspect }]}
      accessibilityLabel={label}
    >
      <Image
        source={url}
        style={StyleSheet.absoluteFill}
        contentFit="contain"
        cachePolicy="memory-disk"
        transition={0}
        autoplay={autoplay}
        onLoad={(event) => {
          const next = event.source.width / event.source.height
          if (Number.isFinite(next) && next > 0 && Math.abs(next - aspect) > 0.01) setAspect(next)
        }}
      />
    </Pressable>
  )
}

function ReplyHeader({
  reply,
  colors,
  onPress,
  onLongPress,
  onUserPress,
}: {
  reply: NonNullable<ChatMessageRow['message']['reply']>
  colors: ThemeColors
  onPress?: () => void
  onLongPress?: () => void
  onUserPress?: (target: UserCardTarget) => void
}) {
  const { fonts, blocked } = useChatDisplay()
  const parentName = blocked?.(null, reply.parentUserName)
    ? BLOCKED_USER_NAME
    : reply.parentDisplayName
  const content = (
    <>
      <Icon name="reply" size={13} color={colors.chatTimestamp} />
      <Text
        style={[styles.replyText, fonts.regular, { color: colors.chatTimestamp }]}
        numberOfLines={1}
      >
        Replying to{' '}
        <Text
          style={fonts.semiBold}
          onPress={
            !onPress && onUserPress
              ? () =>
                  onUserPress(userTargetFromLogin(reply.parentUserName, reply.parentDisplayName))
              : undefined
          }
          suppressHighlighting
        >
          @{parentName}
        </Text>
        : {reply.parentBody}
      </Text>
    </>
  )
  if (!onPress) return <View style={styles.reply}>{content}</View>
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      hitSlop={{ top: 4, bottom: 2 }}
      accessibilityRole="button"
      accessibilityLabel={`Open reply thread from ${parentName}`}
      style={({ pressed }) => [styles.reply, pressed && styles.replyPressed]}
    >
      {content}
    </Pressable>
  )
}

function MessageRow({
  row,
  colors,
  striped,
  dimHistorical = true,
  timestampSlot,
  onLongPress,
  onUserPress,
  onEmotePress,
  onReplyPress,
}: RowProps & { row: ChatMessageRow }) {
  const { message } = row
  const display = useChatDisplay()
  const highlight = useContext(RowHighlightContext)
  // Keyed by row: chat recycles a row's component for other messages.
  const [revealedId, setRevealedId] = useState<string | null>(null)
  const revealed = revealedId === row.id
  const longPress = onLongPress ? () => onLongPress(row) : undefined
  const nameColor = usernameColor(
    message.color,
    message.userName,
    colors.chatBackground,
    display.readableUsernames,
  )
  const isAction = message.flags.isAction
  const name = display.nicknames.get(message.userName.toLowerCase()) ?? message.displayName
  const timestamp = formatTimestamp(message.receivedAt, display.timestampFormat)
  const hidden = row.deleted && display.deletedMessages === 'show-on-hover' && !revealed
  const struck = row.deleted && display.deletedMessages === 'strikethrough'

  let content: ReactNode = (
    <>
      {message.reply ? (
        <ReplyHeader
          reply={message.reply}
          colors={colors}
          onPress={onReplyPress ? () => onReplyPress(row) : undefined}
          onLongPress={longPress}
          onUserPress={onUserPress}
        />
      ) : null}
      <Text
        style={[
          styles.message,
          display.fonts.regular,
          textSize(display, row.tokens),
          { color: isAction ? nameColor : colors.chatMessage },
          isAction && styles.italic,
        ]}
        onLongPress={longPress}
        suppressHighlighting
      >
        {timestampSlot ?? (
          <Timestamp value={timestamp} fontSize={display.fontSize} colors={colors} />
        )}
        {badgeList(row, display, colors)}
        <Text
          style={[display.fonts.semiBold, { color: nameColor }]}
          onPress={onUserPress ? () => onUserPress(userTargetFromMessage(message)) : undefined}
          onLongPress={longPress}
          suppressHighlighting
        >
          {highlightText(name, highlight)}
        </Text>
        {isAction ? ' ' : <Text style={{ color: colors.chatColon }}>: </Text>}
        {hidden ? (
          <Text
            style={[styles.deletedPlaceholder, { color: colors.chatTimestamp }]}
            onPress={() => setRevealedId(row.id)}
            onLongPress={longPress}
            suppressHighlighting
          >
            Message deleted. Tap to show.
          </Text>
        ) : (
          <Text style={struck && styles.struck}>
            {renderInline(row.tokens, colors, {
              onUserPress,
              onEmotePress,
              onLongPress: longPress,
              gifs: display.gifAppearance,
              highlight,
              fonts: display.fonts,
            })}
          </Text>
        )}
      </Text>
      {!hidden && display.gifAppearance === 'display' ? (
        <GifImages
          tokens={row.tokens}
          height={display.gifHeight}
          autoplay={display.animateEmotes}
          onLongPress={longPress}
        />
      ) : null}
    </>
  )

  if (row.suspicious) {
    content = (
      <View style={[styles.callout, { borderLeftColor: colors.chatAutomod }]}>
        <View style={styles.calloutHeader}>
          <Icon name="shield" size={14} color={colors.chatAutomod} />
          <Text style={[styles.calloutTitle, display.fonts.medium, { color: colors.chatMessage }]}>
            {row.suspicious === 'restricted' ? 'Restricted user' : 'Monitored user'}
          </Text>
        </View>
        {content}
      </View>
    )
  } else if (message.flags.isFirst && !row.historical) {
    content = (
      <View style={[styles.callout, { borderLeftColor: colors.chatFirstMessage }]}>
        <View style={styles.calloutHeader}>
          <Icon name="firstMessage" size={14} color={colors.chatFirstMessage} />
          <Text style={[styles.calloutTitle, display.fonts.medium, { color: colors.chatMessage }]}>
            First message
          </Text>
        </View>
        {content}
      </View>
    )
  }

  return (
    <View
      style={[
        styles.row,
        rowChrome(row, display, colors, striped),
        pingHighlighted(row, display) && {
          backgroundColor: colors.chatMentionHighlight,
          borderLeftColor: colors.primary,
          borderLeftWidth: 3,
          paddingLeft: ROW_PADDING - 3,
        },
        dimHistorical && row.historical && styles.historical,
        row.deleted && !hidden && styles.deleted,
      ]}
    >
      {content}
    </View>
  )
}

export function textSize(display: ChatDisplay, tokens?: MessageToken[]): TextStyle {
  const emotes = tokens?.some((token) => token.kind === 'emote' || token.kind === 'cheer')
  return {
    fontSize: display.fontSize,
    lineHeight: emotes ? display.emoteLineHeight : display.lineHeight,
  }
}

export function automodReasonLabel(message: AutomodHeldMessage): string | null {
  const { reason } = message
  if (!reason) return null
  if (reason.kind === 'blocked_term') return 'Blocked term'
  return reason.category ? automodCategoryLabel(reason.category) : null
}

function automodStatusLabel(message: AutomodHeldMessage) {
  switch (message.status) {
    case 'approved':
      return 'Approved'
    case 'denied':
      return 'Denied'
    case 'expired':
      return 'Expired'
    default:
      return null
  }
}

function AutomodRow({
  row,
  colors,
  striped,
  onAutomodPress,
  onUserPress,
  onEmotePress,
}: ChatPressHandlers & {
  row: ChatAutomodRow
  colors: ThemeColors
  striped?: boolean
  onAutomodPress?: (row: ChatAutomodRow) => void
}) {
  const { message } = row
  const display = useChatDisplay()
  const canAct = Boolean(onAutomodPress) && message.status === 'pending'
  const status = automodStatusLabel(message)
  const reason = automodReasonLabel(message)
  const name = display.nicknames.get(message.userName) ?? message.displayName
  const nameColor = usernameColor(
    null,
    message.userName,
    colors.chatBackground,
    display.readableUsernames,
  )

  const body = (
    <View style={[styles.callout, { borderLeftColor: colors.chatAutomod }]}>
      <View style={styles.calloutHeader}>
        <Icon name="shield" size={14} color={colors.chatAutomod} />
        <Text
          style={[
            styles.calloutTitle,
            styles.automodTitle,
            display.fonts.medium,
            { color: colors.chatMessage },
          ]}
          numberOfLines={1}
        >
          AutoMod
          {reason ? <Text style={{ color: colors.chatTimestamp }}> · {reason}</Text> : null}
        </Text>
        {canAct ? (
          <Icon name="chevronRight" size={18} color={colors.chatTimestamp} />
        ) : status ? (
          <Text
            style={[styles.automodStatus, display.fonts.medium, { color: colors.chatTimestamp }]}
          >
            {status}
          </Text>
        ) : null}
      </View>
      <Text
        style={[
          styles.message,
          display.fonts.regular,
          textSize(display, row.tokens),
          { color: colors.chatMessage },
        ]}
      >
        <Timestamp
          value={formatTimestamp(message.receivedAt, display.timestampFormat)}
          fontSize={display.fontSize}
          colors={colors}
        />
        {badgeList(row, display, colors)}
        <Text
          style={[display.fonts.semiBold, { color: nameColor }]}
          onPress={
            onUserPress
              ? () => onUserPress(userTargetFromLogin(message.userName, message.displayName))
              : undefined
          }
          suppressHighlighting
        >
          {name}
        </Text>
        <Text style={{ color: colors.chatColon }}>: </Text>
        {renderInline(row.tokens, colors, { onUserPress, onEmotePress, fonts: display.fonts })}
      </Text>
    </View>
  )

  if (!canAct) {
    return (
      <View
        style={[
          styles.row,
          rowChrome(row, display, colors, striped),
          message.status !== 'pending' && styles.historical,
        ]}
      >
        {body}
      </View>
    )
  }
  return (
    <Pressable
      onPress={() => onAutomodPress!(row)}
      accessibilityRole="button"
      accessibilityLabel={`Message from ${message.displayName} held by AutoMod. Tap to review.`}
      android_ripple={{ color: colors.backgroundSelected }}
      style={({ pressed }) => [
        styles.row,
        rowChrome(row, display, colors, striped),
        pressed && { backgroundColor: colors.backgroundSelected },
      ]}
    >
      {body}
    </Pressable>
  )
}

type NoticeProps = ChatPressHandlers & {
  row: ChatNoticeRow
  colors: ThemeColors
  display: ChatDisplay
  striped?: boolean
}

function ActorName({
  actor,
  colors,
  onUserPress,
}: {
  actor: TwitchNoticeActor
  colors: ThemeColors
  onUserPress?: (target: UserCardTarget) => void
}) {
  const { fonts, readableUsernames } = useChatDisplay()
  const highlight = useContext(RowHighlightContext)
  return (
    <Text
      style={[
        fonts.semiBold,
        {
          color: usernameColor(
            actor.color,
            actor.userName,
            colors.chatBackground,
            readableUsernames,
          ),
        },
      ]}
      onPress={
        onUserPress
          ? () => onUserPress(userTargetFromLogin(actor.userName, actor.displayName))
          : undefined
      }
      suppressHighlighting
    >
      {highlightText(actor.displayName || actor.userName, highlight)}
    </Text>
  )
}

function TextWithName({
  text,
  actor,
  colors,
  onUserPress,
}: {
  text: string
  actor: TwitchNoticeActor | null
  colors: ThemeColors
  onUserPress?: (target: UserCardTarget) => void
}) {
  const highlight = useContext(RowHighlightContext)
  if (!actor) return highlightText(text, highlight)
  const lower = text.toLowerCase()
  let match: { index: number; length: number } | null = null
  for (const candidate of [actor.displayName, actor.userName]) {
    const trimmed = candidate?.trim()
    if (!trimmed) continue
    const index = lower.indexOf(trimmed.toLowerCase())
    if (index < 0) continue
    if (!match || index < match.index || (index === match.index && trimmed.length > match.length)) {
      match = { index, length: trimmed.length }
    }
  }
  if (!match) return highlightText(text, highlight)
  return (
    <>
      {highlightText(text.slice(0, match.index), highlight)}
      <ActorName actor={actor} colors={colors} onUserPress={onUserPress} />
      {highlightText(text.slice(match.index + match.length), highlight)}
    </>
  )
}

function modActionParts(
  message: TwitchSystemMessage,
  colors: ThemeColors,
  highlight: TextHighlight | null,
  onUserPress?: (target: UserCardTarget) => void,
): ReactNode {
  const { actor, target, banDurationSeconds: duration } = message
  const name = (who: TwitchNoticeActor, key: string) => (
    <ActorName key={key} actor={who} colors={colors} onUserPress={onUserPress} />
  )
  const words = (value: string, key: string) => (
    <Text key={key}>{highlightText(value, highlight)}</Text>
  )
  const forDuration = duration != null ? ` for ${duration}s.` : '.'

  if (actor && target) {
    const between: Partial<
      Record<NonNullable<TwitchSystemMessage['modActionKind']>, [string, string]>
    > = {
      timeout: [' timed out ', forDuration],
      ban: [' banned ', '.'],
      untimeout: [' removed ', "'s timeout."],
      unban: [' unbanned ', '.'],
      suspicious_monitored: [' added ', ' as a monitored suspicious chatter.'],
      suspicious_restricted: [' added ', ' as a restricted suspicious chatter.'],
      suspicious_removed: [' removed ', ' from the suspicious user list.'],
    }
    const parts = message.modActionKind ? between[message.modActionKind] : undefined
    if (parts) {
      return [
        name(actor, 'actor'),
        words(parts[0], 'before'),
        name(target, 'target'),
        words(parts[1], 'after'),
      ]
    }
  }
  if (target && message.modActionKind === 'anonymous_timeout') {
    return [
      name(target, 'target'),
      words(duration != null ? ` was timed out for ${duration}s.` : ' was timed out.', 'after'),
    ]
  }
  if (target && message.modActionKind === 'anonymous_ban')
    return [name(target, 'target'), words(' was banned.', 'after')]
  return (
    <TextWithName
      text={message.text}
      actor={target ?? actor}
      colors={colors}
      onUserPress={onUserPress}
    />
  )
}

function EventNotice({ row, colors, display, striped, onUserPress, onEmotePress }: NoticeProps) {
  const { message } = row
  const highlight = useContext(RowHighlightContext)
  const isRaid = message.event === 'raid'
  const icon: IconName = isRaid ? 'users' : /gift|anon/i.test(message.msgId ?? '') ? 'gift' : 'star'
  const accent = message.actor?.color ?? (isRaid ? colors.chatRaidBorder : colors.chatSubBorder)
  const viewers =
    isRaid && message.viewerCount != null && message.actor
      ? `${message.viewerCount} ${message.viewerCount === 1 ? 'viewer' : 'viewers'}`
      : null

  return (
    <View style={[styles.row, rowChrome(row, display, colors, striped)]}>
      <View
        style={[styles.eventBlock, { backgroundColor: colors.chatNotice, borderLeftColor: accent }]}
      >
        <Text
          style={[
            styles.message,
            display.fonts.semiBold,
            textSize(display),
            { color: colors.chatMessage },
          ]}
        >
          <Timestamp
            value={formatTimestamp(message.receivedAt, display.timestampFormat)}
            fontSize={display.fontSize}
            colors={colors}
          />
          <InlineIcon
            name={icon}
            size={Math.round(display.fontSize * 1.1)}
            fontSize={display.fontSize}
            color={colors.chatTimestamp}
          />
          {viewers ? (
            <>
              <ActorName actor={message.actor!} colors={colors} onUserPress={onUserPress} /> is
              raiding with {viewers}!
            </>
          ) : (
            <TextWithName
              text={message.headline}
              actor={message.actor}
              colors={colors}
              onUserPress={onUserPress}
            />
          )}
        </Text>
        {row.tokens.length > 0 ? (
          <Text
            style={[
              styles.message,
              display.fonts.regular,
              textSize(display, row.tokens),
              { color: colors.chatMessage },
            ]}
          >
            {renderInline(row.tokens, colors, {
              onUserPress,
              onEmotePress,
              highlight,
              fonts: display.fonts,
            })}
          </Text>
        ) : null}
      </View>
    </View>
  )
}

const ANNOUNCEMENT_GRADIENTS: Record<string, [string, string]> = {
  primary: ['#9146ff', '#9146ff'],
  blue: ['#00d6d6', '#9146ff'],
  green: ['#00db84', '#57bee6'],
  orange: ['#ffb31a', '#e0e000'],
  purple: ['#9146ff', '#ff75e6'],
}

function AnnouncementEdge({ colors: [start, end] }: { colors: [string, string] }) {
  return (
    <View
      style={[
        styles.announcementEdge,
        {
          backgroundColor: start,
          experimental_backgroundImage: `linear-gradient(180deg, ${start}, ${end})`,
        },
      ]}
    />
  )
}

function AnnouncementNotice({
  row,
  colors,
  display,
  striped,
  onUserPress,
  onEmotePress,
}: NoticeProps) {
  const { message } = row
  const highlight = useContext(RowHighlightContext)
  const gradient = ANNOUNCEMENT_GRADIENTS[
    message.announcementTheme?.toLowerCase() ?? 'primary'
  ] ?? [message.accentColor ?? '#9146ff', message.accentColor ?? '#9146ff']

  return (
    <View style={[styles.row, styles.announcementRow, rowChrome(row, display, colors, striped)]}>
      <View style={styles.announcement}>
        <AnnouncementEdge colors={gradient} />
        <View style={styles.announcementContent}>
          <View style={[styles.announcementHeader, { backgroundColor: colors.chatNotice }]}>
            <Icon name="megaphone" size={14} color={colors.chatMessage} />
            <Text
              style={[styles.calloutTitle, display.fonts.medium, { color: colors.chatMessage }]}
            >
              Announcement
            </Text>
          </View>
          <Text
            style={[
              styles.message,
              styles.announcementBody,
              display.fonts.regular,
              textSize(display, row.tokens),
              { color: colors.chatMessage, backgroundColor: colors.chatAnnouncementBody },
            ]}
          >
            <Timestamp
              value={formatTimestamp(message.receivedAt, display.timestampFormat)}
              fontSize={display.fontSize}
              colors={colors}
            />
            {message.actor ? (
              <>
                {badgeList(row, display, colors)}
                <ActorName actor={message.actor} colors={colors} onUserPress={onUserPress} />
                <Text style={{ color: colors.chatColon }}>: </Text>
              </>
            ) : null}
            {row.tokens.length > 0
              ? renderInline(row.tokens, colors, {
                  onUserPress,
                  onEmotePress,
                  highlight,
                  fonts: display.fonts,
                })
              : highlightText(message.headline, highlight)}
          </Text>
        </View>
        <AnnouncementEdge colors={gradient} />
      </View>
    </View>
  )
}

function InlineNotice({ row, colors, display, striped, onUserPress }: NoticeProps) {
  const { message } = row
  const highlight = useContext(RowHighlightContext)
  const isModAction = message.event === 'mod_action'
  return (
    <View style={[styles.row, rowChrome(row, display, colors, striped)]}>
      <Text
        style={[
          styles.message,
          display.fonts.regular,
          textSize(display),
          { color: message.level === 'error' ? colors.destructive : colors.chatTimestamp },
        ]}
      >
        <Timestamp
          value={formatTimestamp(message.receivedAt, display.timestampFormat)}
          fontSize={display.fontSize}
          colors={colors}
        />
        {isModAction ? (
          <>
            <InlineIcon
              name="shield"
              size={Math.round(display.fontSize * 1.1)}
              fontSize={display.fontSize}
              color={colors.chatTimestamp}
            />
            {modActionParts(message, colors, highlight, onUserPress)}
          </>
        ) : (
          <TextWithName
            text={message.text}
            actor={message.actor}
            colors={colors}
            onUserPress={onUserPress}
          />
        )}
      </Text>
    </View>
  )
}

function NoticeRow(props: Omit<NoticeProps, 'display'>) {
  const display = useChatDisplay()
  switch (props.row.message.event) {
    case 'subscription':
    case 'raid':
      return <EventNotice {...props} display={display} />
    case 'announcement':
      return <AnnouncementNotice {...props} display={display} />
    default:
      return <InlineNotice {...props} display={display} />
  }
}

export type RowSwipeStyles = {
  row: AnimatedStyle<ViewStyle>
  hint: AnimatedStyle<ViewStyle>
  icon: AnimatedStyle<ViewStyle>
  armedIcon: AnimatedStyle<ViewStyle>
}

export type RowSwipe = {
  styles: RowSwipeStyles
  rows: SwipeRowStore
}

export const RowRaiseContext = createContext<((raised: boolean) => void) | null>(null)

function subscribeNever() {
  return () => {}
}

export const ChatRowView = memo(function ChatRowView({
  row,
  colors,
  onLongPress,
  onAutomodPress,
  onUserPress,
  onEmotePress,
  onReplyPress,
  onTouchRow,
  swipe,
  jumpHighlighted = false,
  selected,
}: RowProps & {
  onTouchRow?: (row: ChatRow) => void
  swipe?: RowSwipe
  jumpHighlighted?: boolean
  selected?: boolean
}) {
  const rowRef = useRef<ViewInstance>(null)
  const swipeRows = swipe?.rows
  const rowId = row.id
  const isSwipeRow = useCallback(() => swipeRows?.get() === rowId, [swipeRows, rowId])
  const swiping = useSyncExternalStore(swipeRows?.subscribe ?? subscribeNever, isSwipeRow)
  const raise = useContext(RowRaiseContext)
  useLayoutEffect(() => {
    if (!raise || !swiping) return
    raise(true)
    return () => raise(false)
  }, [raise, swiping])
  const touch = useRef<TouchPoint | undefined>(undefined)
  const handleLongPress = useMemo(
    () =>
      onLongPress
        ? (pressed: ChatMessageRow) => {
            const view = rowRef.current
            const pressedAt = touch.current
            if (!view) return onLongPress(pressed, undefined, pressedAt)
            view.measureInWindow((x, y, width, height) =>
              onLongPress(pressed, { x, y, width, height }, pressedAt),
            )
          }
        : undefined,
    [onLongPress],
  )
  const body = (
    <ChatRowBody
      row={row}
      colors={colors}
      onLongPress={handleLongPress}
      onAutomodPress={onAutomodPress}
      onUserPress={onUserPress}
      onEmotePress={onEmotePress}
      onReplyPress={onReplyPress}
    />
  )
  return (
    <View
      ref={rowRef}
      collapsable={false}
      onTouchStart={
        onLongPress || onTouchRow
          ? (event) => {
              touch.current = { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY }
              onTouchRow?.(row)
            }
          : undefined
      }
    >
      {swipe ? (
        <Animated.View style={swiping ? swipe.styles.row : undefined}>
          {body}
          {swiping && row.kind === 'chat' ? <SwipeTail row={row} colors={colors} /> : null}
        </Animated.View>
      ) : (
        body
      )}
      {swipe && swiping ? <SwipeReplyHint styles={swipe.styles} colors={colors} /> : null}
      {selected !== undefined ? <SelectionTint active={selected} colors={colors} /> : null}
      {jumpHighlighted ? <JumpFlash colors={colors} /> : null}
    </View>
  )
})

export function ChatRowBody({
  row,
  colors,
  striped,
  dimHistorical = true,
  timestampSlot,
  onLongPress,
  onAutomodPress,
  onUserPress,
  onEmotePress,
  onReplyPress,
}: RowProps) {
  switch (row.kind) {
    case 'chat':
      return (
        <MessageRow
          row={row}
          colors={colors}
          striped={striped}
          dimHistorical={dimHistorical}
          timestampSlot={timestampSlot}
          onLongPress={onLongPress}
          onUserPress={onUserPress}
          onEmotePress={onEmotePress}
          onReplyPress={onReplyPress}
        />
      )
    case 'automod':
      return (
        <AutomodRow
          row={row}
          colors={colors}
          striped={striped}
          onAutomodPress={onAutomodPress}
          onUserPress={onUserPress}
          onEmotePress={onEmotePress}
        />
      )
    default:
      return (
        <NoticeRow
          row={row}
          colors={colors}
          striped={striped}
          onUserPress={onUserPress}
          onEmotePress={onEmotePress}
        />
      )
  }
}

function SwipeTail({ row, colors }: { row: ChatMessageRow; colors: ThemeColors }) {
  const display = useChatDisplay()
  const chrome = rowChrome(row, display, colors)
  const pinged = pingHighlighted(row, display)
  if (!chrome && !pinged) return null
  return (
    <View
      pointerEvents="none"
      style={[
        styles.swipeTail,
        chrome,
        pinged && { backgroundColor: colors.chatMentionHighlight },
        row.historical && styles.historical,
      ]}
    />
  )
}

function SwipeReplyHint({
  styles: swipe,
  colors,
}: {
  styles: RowSwipeStyles
  colors: ThemeColors
}) {
  return (
    <View pointerEvents="none" style={styles.swipeHint}>
      <Animated.View style={[styles.swipeHintIcon, swipe.hint]}>
        <Animated.View style={[styles.swipeHintGlyph, swipe.icon]}>
          <Icon name="reply" size={20} color={colors.onSecondaryContainer} />
        </Animated.View>
        <Animated.View style={[styles.swipeHintGlyph, swipe.armedIcon]}>
          <Icon name="reply" size={20} color={colors.onPrimaryContainer} />
        </Animated.View>
      </Animated.View>
    </View>
  )
}

const JUMP_HOLD_MS = 1100
const JUMP_FADE_MS = 1300
export const JUMP_HIGHLIGHT_MS = JUMP_HOLD_MS + JUMP_FADE_MS

function JumpFlash({ colors }: { colors: ThemeColors }) {
  const { reduceMotion } = useChatDisplay()
  const opacity = useSharedValue(1)
  useEffect(() => {
    if (reduceMotion) {
      opacity.set(1)
      return
    }
    opacity.set(withDelay(JUMP_HOLD_MS, withTiming(0, { duration: JUMP_FADE_MS })))
  }, [opacity, reduceMotion])
  const style = useAnimatedStyle(() => ({ opacity: opacity.get() }))
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.jumpFlash,
        { backgroundColor: `${colors.primary}38`, borderLeftColor: colors.primary },
        style,
      ]}
    />
  )
}

const TINT_IN = { duration: 120, easing: Easing.out(Easing.quad) }
const TINT_OUT = { duration: 220, easing: Easing.in(Easing.quad) }

function SelectionTint({ active, colors }: { active: boolean; colors: ThemeColors }) {
  const opacity = useSharedValue(0)
  useEffect(() => {
    opacity.set(withTiming(active ? 1 : 0, active ? TINT_IN : TINT_OUT))
  }, [active, opacity])
  const style = useAnimatedStyle(() => ({ opacity: opacity.get() }))
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.selectionTint, { backgroundColor: `${colors.primary}2E` }, style]}
    />
  )
}

const ROW_PADDING = Spacing.three - 4
export const HISTORICAL_OPACITY = 0.5

const styles = StyleSheet.create({
  row: {
    paddingHorizontal: ROW_PADDING,
    paddingVertical: 4,
  },
  message: {
    fontSize: ChatMetrics.fontSize,
  },
  timestamp: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  link: {
    textDecorationLine: 'underline',
  },
  italic: {
    fontStyle: 'italic',
  },
  reply: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 1,
  },
  replyPressed: {
    opacity: 0.6,
  },
  replyText: {
    flexShrink: 1,
    fontSize: 12,
    lineHeight: 16,
  },
  gif: {
    maxWidth: '100%',
    marginTop: 2,
    borderRadius: 4,
    overflow: 'hidden',
  },
  callout: {
    borderLeftWidth: 3,
    paddingLeft: Spacing.two,
    marginLeft: -ROW_PADDING,
    paddingVertical: 2,
  },
  calloutHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
  },
  calloutTitle: {
    fontSize: 12,
  },
  automodTitle: {
    flex: 1,
  },
  automodStatus: {
    fontSize: 11,
  },
  historical: {
    opacity: HISTORICAL_OPACITY,
  },
  jumpFlash: {
    ...StyleSheet.absoluteFill,
    borderLeftWidth: 3,
  },
  selectionTint: {
    ...StyleSheet.absoluteFill,
  },
  swipeTail: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: '100%',
    width: SWIPE_REPLY_MAX,
  },
  swipeHint: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    width: SWIPE_REPLY_DISTANCE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swipeHintIcon: {
    width: SWIPE_HINT_SIZE,
    height: SWIPE_HINT_SIZE,
  },
  swipeHintGlyph: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleted: {
    opacity: 0.4,
  },
  struck: {
    textDecorationLine: 'line-through',
  },
  deletedPlaceholder: {
    fontStyle: 'italic',
  },
  eventBlock: {
    borderLeftWidth: 4,
    marginHorizontal: -ROW_PADDING,
    paddingHorizontal: ROW_PADDING,
    paddingVertical: Spacing.one + 2,
    gap: 4,
  },
  announcementRow: {
    paddingHorizontal: 0,
  },
  announcement: {
    flexDirection: 'row',
  },
  announcementEdge: {
    width: 4,
  },
  announcementContent: {
    flex: 1,
  },
  announcementHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: ROW_PADDING - 4,
    paddingVertical: 4,
  },
  announcementBody: {
    paddingHorizontal: ROW_PADDING - 4,
    paddingVertical: 6,
  },
})
