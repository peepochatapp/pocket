import { Image } from 'expo-image'
import { memo, useState, type ReactNode } from 'react'
import { Linking, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native'

import { formatTimestamp, useChatDisplay, type ChatDisplay } from '@/components/chat/chat-display'
import { EmoteImage } from '@/components/chat/emote-image'
import { Icon } from '@/components/ui/icon'
import { ChatMetrics, Fonts, Spacing, type ThemeColors } from '@/constants/theme'
import type { ChatMessageRow, ChatNoticeRow, ChatRow } from '@/lib/chat/chat-store'
import type { MessageToken } from '@/lib/chat/message-tokens'
import {
  userTargetFromLogin,
  userTargetFromMessage,
  type UserCardTarget,
} from '@/lib/chat/user-card'
import { readableUsernameColor } from '@/lib/chat/username-color'
import type { EmoteEntry } from '@/lib/emotes/emotes'

/** Taps on names, mentions and emotes. Keep these stable; rows are memoized. */
export type ChatPressHandlers = {
  onUserPress?: (target: UserCardTarget) => void
  onEmotePress?: (emote: EmoteEntry) => void
}

type RowProps = ChatPressHandlers & {
  row: ChatRow
  colors: ThemeColors
  onLongPress?: (row: ChatMessageRow) => void
}

/** Alternating backgrounds and separators, shared by every row kind. */
function rowChrome(row: ChatRow, display: ChatDisplay, colors: ThemeColors): ViewStyle | null {
  const striped = display.alternatingRows && (row.seq & 1) === 0
  if (!striped && !display.separators) return null
  return {
    backgroundColor: striped ? colors.chatRowAlt : undefined,
    borderBottomWidth: display.separators ? StyleSheet.hairlineWidth : 0,
    borderBottomColor: colors.divider,
  }
}

function openLink(url: string) {
  void Linking.openURL(url).catch(() => {})
}

/**
 * Renders tokens as children of a single <Text>. Plain words are merged into
 * one string; emotes become inline views. Keeping a message to one text node
 * (instead of one per word) is what keeps long lists cheap to lay out.
 */
export function renderInline(
  tokens: MessageToken[],
  colors: ThemeColors,
  handlers: ChatPressHandlers & { onLongPress?: () => void } = {}
): ReactNode[] {
  const { onUserPress, onEmotePress, onLongPress } = handlers
  const children: ReactNode[] = []
  let text = ''

  const flush = () => {
    if (text) {
      children.push(text)
      text = ''
    }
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
            style={styles.mention}
            onPress={onUserPress ? () => onUserPress(userTargetFromLogin(token.login)) : undefined}
            onLongPress={onLongPress}
            suppressHighlighting>
            {token.text}
          </Text>
        )
        break
      case 'link':
        text += space
        flush()
        children.push(
          <Text
            key={index}
            style={[styles.link, { color: colors.chatLink }]}
            onPress={() => openLink(token.url)}
            onLongPress={onLongPress}
            suppressHighlighting>
            {token.text}
          </Text>
        )
        break
      case 'emote':
        text += space
        flush()
        children.push(
          onEmotePress ? (
            <Pressable
              key={index}
              onPress={() => onEmotePress(token.emote)}
              onLongPress={onLongPress}
              accessibilityRole="button"
              accessibilityLabel={token.emote.code}>
              <EmoteImage emote={token.emote} overlays={token.overlays} />
            </Pressable>
          ) : (
            <View key={index}>
              <EmoteImage emote={token.emote} overlays={token.overlays} />
            </View>
          )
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
function Timestamp({ value, fontSize, colors }: { value: string | null; fontSize: number; colors: ThemeColors }) {
  if (!value) return null
  return (
    <Text style={[styles.timestamp, { fontSize: Math.max(9, fontSize - 3), color: colors.chatTimestamp }]}>
      {value}
      {'\u2002'}
    </Text>
  )
}

function MessageRow({
  row,
  colors,
  onLongPress,
  onUserPress,
  onEmotePress,
}: RowProps & { row: ChatMessageRow }) {
  const { message } = row
  const display = useChatDisplay()
  const [revealed, setRevealed] = useState(false)
  const longPress = onLongPress ? () => onLongPress(row) : undefined
  const nameColor = readableUsernameColor(message.color, message.userName, colors.chatBackground)
  const isAction = message.flags.isAction
  const name = display.nicknames.get(message.userName.toLowerCase()) ?? message.displayName
  const timestamp = formatTimestamp(message.receivedAt, display.timestampFormat)
  const hidden = row.deleted && display.deletedMessages === 'show-on-hover' && !revealed
  const struck = row.deleted && display.deletedMessages === 'strikethrough'
  const badgeSize = display.badgeSize
  const textSize = { fontSize: display.fontSize }

  let content: ReactNode = (
    <>
      {message.reply ? (
        <View style={styles.reply}>
          <Icon name="reply" size={13} color={colors.chatTimestamp} />
          <Text style={[styles.replyText, { color: colors.chatTimestamp }]} numberOfLines={1}>
            Replying to{' '}
            <Text
              style={styles.replyName}
              onPress={
                onUserPress && message.reply
                  ? () =>
                      onUserPress(
                        userTargetFromLogin(message.reply!.parentUserName, message.reply!.parentDisplayName)
                      )
                  : undefined
              }
              suppressHighlighting>
              @{message.reply.parentDisplayName}
            </Text>
            :{' '}
            {message.reply.parentBody}
          </Text>
        </View>
      ) : null}
      <Text
        style={[
          styles.message,
          textSize,
          { color: isAction ? nameColor : colors.chatMessage },
          isAction && styles.italic,
        ]}
        onLongPress={longPress}
        suppressHighlighting>
        <Timestamp value={timestamp} fontSize={display.fontSize} colors={colors} />
        {(display.twitchBadges ? row.badges : []).map((badge, index) => (
          <View
            key={`${badge.url}-${index}`}
            // Nudged down to center on the text line, like the emotes.
            style={{ width: badgeSize + 4, height: badgeSize, transform: [{ translateY: Math.round(badgeSize / 6) }] }}>
            <Image
              source={badge.url}
              style={{ width: badgeSize, height: badgeSize }}
              cachePolicy="memory-disk"
              transition={0}
              accessibilityLabel={badge.title}
            />
          </View>
        ))}
        <Text
          style={[styles.name, { color: nameColor }]}
          onPress={onUserPress ? () => onUserPress(userTargetFromMessage(message)) : undefined}
          onLongPress={longPress}
          suppressHighlighting>
          {name}
        </Text>
        {isAction ? ' ' : <Text style={{ color: colors.chatColon }}>: </Text>}
        {hidden ? (
          <Text
            style={[styles.deletedPlaceholder, { color: colors.chatTimestamp }]}
            onPress={() => setRevealed(true)}
            onLongPress={longPress}
            suppressHighlighting>
            Message deleted. Tap to show.
          </Text>
        ) : (
          <Text style={struck && styles.struck}>
            {renderInline(row.tokens, colors, { onUserPress, onEmotePress, onLongPress: longPress })}
          </Text>
        )}
      </Text>
    </>
  )

  if (message.flags.isFirst && !row.historical) {
    content = (
      <View style={[styles.callout, { borderLeftColor: colors.chatFirstMessage }]}>
        <Text style={[styles.calloutHeader, { color: colors.chatMessage }]}>First message</Text>
        {content}
      </View>
    )
  }

  return (
    <View
      style={[
        styles.row,
        rowChrome(row, display, colors),
        row.mentionsSelf && display.highlightPings && {
          backgroundColor: colors.chatMentionHighlight,
          borderLeftColor: colors.primary,
          borderLeftWidth: 3,
          paddingLeft: ROW_PADDING - 3,
        },
        row.historical && styles.historical,
        row.deleted && !hidden && styles.deleted,
      ]}>
      {content}
    </View>
  )
}

function NoticeRow({
  row,
  colors,
  onUserPress,
  onEmotePress,
}: ChatPressHandlers & { row: ChatNoticeRow; colors: ThemeColors }) {
  const { message } = row
  const display = useChatDisplay()
  const chrome = rowChrome(row, display, colors)
  const accent =
    message.event === 'subscription'
      ? colors.chatSubBorder
      : message.event === 'raid'
        ? colors.chatRaidBorder
        : message.event === 'announcement'
          ? (message.accentColor ?? colors.chatSubBorder)
          : null

  if (!accent) {
    return (
      <View style={[styles.row, chrome]}>
        <Text
          style={[
            styles.message,
            { fontSize: display.fontSize, color: message.level === 'error' ? colors.destructive : colors.chatTimestamp },
          ]}>
          <Timestamp
            value={formatTimestamp(message.receivedAt, display.timestampFormat)}
            fontSize={display.fontSize}
            colors={colors}
          />
          {message.text}
        </Text>
      </View>
    )
  }

  return (
    <View style={[styles.row, chrome, styles.highlight, { backgroundColor: colors.chatNotice, borderLeftColor: accent }]}>
      <Text style={[styles.highlightHeadline, { color: colors.chatMessage }]}>{message.headline}</Text>
      {row.tokens.length > 0 ? (
        <Text style={[styles.message, { fontSize: display.fontSize, color: colors.chatMessage }]}>
          {renderInline(row.tokens, colors, { onUserPress, onEmotePress })}
        </Text>
      ) : null}
    </View>
  )
}

export const ChatRowView = memo(function ChatRowView({
  row,
  colors,
  onLongPress,
  onUserPress,
  onEmotePress,
}: RowProps) {
  return row.kind === 'chat' ? (
    <MessageRow
      row={row}
      colors={colors}
      onLongPress={onLongPress}
      onUserPress={onUserPress}
      onEmotePress={onEmotePress}
    />
  ) : (
    <NoticeRow row={row} colors={colors} onUserPress={onUserPress} onEmotePress={onEmotePress} />
  )
})

const ROW_PADDING = Spacing.three - 4

const styles = StyleSheet.create({
  row: {
    paddingHorizontal: ROW_PADDING,
    paddingVertical: 4,
  },
  // No fixed lineHeight: lines holding an emote grow to fit it, plain lines
  // keep the font's natural height.
  message: {
    fontSize: ChatMetrics.fontSize,
    fontFamily: Fonts.regular,
  },
  timestamp: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  name: {
    fontFamily: Fonts.semiBold,
  },
  mention: {
    fontFamily: Fonts.semiBold,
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
  replyText: {
    flexShrink: 1,
    fontSize: 12,
    lineHeight: 16,
  },
  replyName: {
    fontFamily: Fonts.semiBold,
  },
  callout: {
    borderLeftWidth: 3,
    paddingLeft: Spacing.two,
    marginLeft: -ROW_PADDING,
    paddingVertical: 2,
  },
  calloutHeader: {
    fontSize: 12,
    fontFamily: Fonts.medium,
    marginBottom: 2,
  },
  historical: {
    opacity: 0.5,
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
  highlight: {
    borderLeftWidth: 3,
    paddingVertical: Spacing.two,
    marginVertical: 2,
    gap: 2,
  },
  highlightHeadline: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: Fonts.medium,
  },
})
