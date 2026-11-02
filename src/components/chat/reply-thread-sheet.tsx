import { useMemo, useState, type ReactNode } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'

import { EmoteCardSheet } from '@/components/cards/emote-card-sheet'
import { UserCardSheet } from '@/components/cards/user-card-sheet'
import { badgeList, renderInline } from '@/components/chat/chat-message-row'
import { formatTimestamp, useChatDisplay } from '@/components/chat/chat-display'
import { Icon } from '@/components/ui/icon'
import { Sheet, SheetScrollable } from '@/components/ui/sheet'
import { Fonts, Radius, Spacing, type ThemeColors } from '@/constants/theme'
import { useChatRows } from '@/hooks/chat/use-chat'
import { useTheme } from '@/hooks/use-theme'
import type { ChatMessageRow } from '@/lib/chat/chat-store'
import {
  buildReplyThread,
  replyTargetFromMessage,
  threadSize,
  type ReplyTarget,
  type ReplyThread,
} from '@/lib/chat/reply-threads'
import { userTargetFromLogin, userTargetFromMessage, type UserCardTarget } from '@/lib/chat/user-card'
import { readableUsernameColor } from '@/lib/chat/username-color'
import type { EmoteEntry } from '@/lib/emotes/emotes'
import { BLOCKED_USER_NAME } from '@/lib/twitch/blocked-users'

type Props = {
  /** Any message in the thread; null hides the sheet. */
  seed: ReplyTarget | null
  channelLogin: string
  /** The message the composer is replying to, tagged if it's in this thread. */
  selectedId: string | null
  /** Replies to a message. Omit to make the sheet read-only. */
  onSelect?: (target: ReplyTarget) => void
  onMention?: (displayName: string) => void
  onClose: () => void
}

/** The whole reply thread a message belongs to: the original on top, replies under it. */
export function ReplyThreadSheet({ seed, channelLogin, selectedId, onSelect, onMention, onClose }: Props) {
  const colors = useTheme()
  const [shown, setShown] = useState(seed)
  const [userCard, setUserCard] = useState<UserCardTarget | null>(null)
  const [emoteCard, setEmoteCard] = useState<EmoteEntry | null>(null)

  // Keep the last thread on screen while the sheet animates out.
  if (seed && seed !== shown) {
    setShown(seed)
    setUserCard(null)
    setEmoteCard(null)
  }
  if (!shown) return null

  return (
    <Sheet visible={seed !== null} onClose={onClose} maxHeight="80%">
      <ThreadBody
        seed={shown}
        channelLogin={channelLogin}
        selectedId={selectedId}
        colors={colors}
        onSelect={onSelect}
        onUserPress={setUserCard}
        onEmotePress={setEmoteCard}
      />

      {/* Rendered inside this sheet so they stack on top of it (iOS can't show sibling modals). */}
      <UserCardSheet
        target={userCard}
        channelLogin={channelLogin}
        onClose={() => setUserCard(null)}
        onMention={onMention}
      />
      <EmoteCardSheet emote={emoteCard} onClose={() => setEmoteCard(null)} />
    </Sheet>
  )
}

type Handlers = {
  colors: ThemeColors
  selectedId: string | null
  onSelect?: (target: ReplyTarget) => void
  onUserPress: (target: UserCardTarget) => void
  onEmotePress: (emote: EmoteEntry) => void
}

function ThreadBody({ seed, channelLogin, ...handlers }: Handlers & { seed: ReplyTarget; channelLogin: string }) {
  const { colors } = handlers
  // Subscribed, so new replies show up while the sheet is open.
  const rows = useChatRows(channelLogin)
  const { blocked } = useChatDisplay()
  const thread = useMemo(() => {
    if (!blocked) return buildReplyThread(rows, seed)
    // Blocked users' messages drop out; a blocked original is quoted without their name.
    const visible = rows.filter((row) => row.kind !== 'chat' || !blocked(row.message.userId, row.message.userName))
    const built = buildReplyThread(visible, seed)
    const snapshot = built.rootSnapshot
    if (!snapshot || !blocked(null, snapshot.userName)) return built
    return { ...built, rootSnapshot: { ...snapshot, displayName: BLOCKED_USER_NAME, color: null } }
  }, [blocked, rows, seed])
  const count = threadSize(thread)

  return (
    <>
      <View style={styles.titleRow}>
        <Text style={[styles.title, { color: colors.text }]}>Thread</Text>
        <Text style={[styles.count, { color: colors.textSecondary }]}>
          {count} message{count === 1 ? '' : 's'}
        </Text>
      </View>

      <SheetScrollable>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content} bounces={false}>
          <ThreadRoot thread={thread} index={0} {...handlers} />
          {thread.replies.map((row, i) => (
            <ThreadMessage key={row.id} row={row} threadId={thread.threadId} index={i + 1} {...handlers} />
          ))}
          {thread.replies.length === 0 ? (
            <Text style={[styles.empty, { color: colors.textSecondary }]}>No replies yet.</Text>
          ) : null}
        </ScrollView>
      </SheetScrollable>
    </>
  )
}

function ThreadRoot({ thread, index, ...handlers }: Handlers & { thread: ReplyThread; index: number }) {
  const { colors, selectedId, onSelect, onUserPress } = handlers
  const { fonts } = useChatDisplay()
  if (thread.rootRow) return <ThreadMessage row={thread.rootRow} threadId={thread.threadId} index={index} {...handlers} />

  const snapshot = thread.rootSnapshot
  if (!snapshot) {
    return (
      <Text style={[styles.missing, { color: colors.textSecondary }]}>
        The original message is no longer in chat.
      </Text>
    )
  }
  // Only what the replies quoted survives: no badges, emotes or time.
  const target: ReplyTarget = {
    messageId: snapshot.id,
    threadId: thread.threadId,
    userName: snapshot.userName,
    displayName: snapshot.displayName,
    text: snapshot.text,
    color: snapshot.color,
  }
  return (
    <MessageShell
      colors={colors}
      index={index}
      selected={snapshot.id === selectedId}
      onReply={onSelect ? () => onSelect(target) : undefined}
      replyLabel={snapshot.displayName}
      header={
        <Name
          userName={snapshot.userName}
          displayName={snapshot.displayName}
          color={snapshot.color}
          colors={colors}
          onPress={() => onUserPress(userTargetFromLogin(snapshot.userName, snapshot.displayName))}
        />
      }>
      <Text style={[styles.body, fonts.regular, { color: colors.chatMessage }]}>{snapshot.text}</Text>
    </MessageShell>
  )
}

function ThreadMessage({
  row,
  threadId,
  index,
  colors,
  selectedId,
  onSelect,
  onUserPress,
  onEmotePress,
}: Handlers & { row: ChatMessageRow; threadId: string; index: number }) {
  const display = useChatDisplay()
  const { message } = row
  const nameColor = readableUsernameColor(message.color, message.userName, colors.chatBackground)
  const timestamp = formatTimestamp(message.receivedAt, display.timestampFormat)
  const reply = message.reply
  // Threads are flat, so say who a reply answered when it wasn't the original.
  const answered =
    reply && reply.parentMessageId !== threadId
      ? display.blocked?.(null, reply.parentUserName)
        ? BLOCKED_USER_NAME
        : reply.parentDisplayName
      : null
  // Deleted messages can't be replied to.
  const onReply = onSelect && !row.deleted ? () => onSelect({ ...replyTargetFromMessage(message), threadId }) : undefined

  return (
    <MessageShell
      colors={colors}
      index={index}
      selected={row.id === selectedId}
      onReply={onReply}
      replyLabel={message.displayName}
      header={
        <>
          {timestamp ? <Text style={[styles.meta, { color: colors.chatTimestamp }]}>{timestamp}</Text> : null}
          <Text style={[styles.nameLine, display.fonts.regular]} numberOfLines={1}>
            {badgeList(row, display, colors)}
            <Name
              userName={message.userName}
              displayName={message.displayName}
              color={message.color}
              colors={colors}
              onPress={() => onUserPress(userTargetFromMessage(message))}
            />
          </Text>
          {answered ? (
            <Text style={[styles.meta, styles.answered, { color: colors.textSecondary }]} numberOfLines={1}>
              to @{answered}
            </Text>
          ) : null}
        </>
      }>
      {row.deleted ? (
        <Text style={[styles.body, display.fonts.regular, styles.deleted, { color: colors.textSecondary }]}>
          Message deleted
        </Text>
      ) : (
        <Text
          style={[
            styles.body,
            display.fonts.regular,
            { color: message.flags.isAction ? nameColor : colors.chatMessage },
            message.flags.isAction && styles.italic,
          ]}>
          {renderInline(row.tokens, colors, { onUserPress, onEmotePress, fonts: display.fonts })}
        </Text>
      )}
    </MessageShell>
  )
}

function Name({
  userName,
  displayName,
  color,
  colors,
  onPress,
}: {
  userName: string
  displayName: string
  color: string | null
  colors: ThemeColors
  onPress: () => void
}) {
  const display = useChatDisplay()
  const name = display.blocked?.(null, userName)
    ? BLOCKED_USER_NAME
    : (display.nicknames.get(userName.toLowerCase()) ?? displayName)
  return (
    <Text
      style={[styles.name, display.fonts.semiBold, { color: readableUsernameColor(color, userName, colors.chatBackground) }]}
      onPress={onPress}
      suppressHighlighting>
      {name}
    </Text>
  )
}

/** One message: header and body on the left, a reply button on the right. */
function MessageShell({
  colors,
  index,
  selected,
  onReply,
  replyLabel,
  header,
  children,
}: {
  colors: ThemeColors
  /** Position in the thread, for alternating backgrounds. */
  index: number
  selected: boolean
  onReply?: () => void
  replyLabel: string
  header: ReactNode
  children: ReactNode
}) {
  const display = useChatDisplay()
  // Same row chrome as chat, so the thread follows the alternating rows and separator settings.
  const striped = display.alternatingRows && index % 2 === 1
  return (
    <Pressable
      onPress={onReply}
      disabled={!onReply}
      style={({ pressed }) => [
        styles.message,
        striped && { backgroundColor: colors.chatRowAlt },
        display.separators && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
        (selected || pressed) && { backgroundColor: colors.chatMentionHighlight },
      ]}>
      <View style={styles.messageMain}>
        <View style={styles.header}>
          {header}
          {selected ? (
            <View style={[styles.tag, { backgroundColor: colors.primary }]}>
              <Text style={[styles.tagText, { color: colors.primaryForeground }]}>Replying</Text>
            </View>
          ) : null}
        </View>
        {children}
      </View>
      {onReply ? (
        <Pressable
          onPress={onReply}
          accessibilityRole="button"
          accessibilityLabel={`Reply to ${replyLabel}`}
          style={({ pressed }) => [styles.replyButton, pressed && { backgroundColor: colors.backgroundSelected }]}>
          <Icon name="reply" size={18} color={selected ? colors.chatLink : colors.textSecondary} />
        </Pressable>
      ) : null}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  titleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two + 2,
  },
  title: {
    fontSize: 17,
    fontFamily: Fonts.bold,
  },
  count: {
    fontSize: 13,
    fontFamily: Fonts.medium,
  },
  scroll: {
    flexShrink: 1,
  },
  content: {
    paddingBottom: Spacing.four,
  },
  message: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: Spacing.three,
    paddingVertical: Spacing.two,
  },
  messageMain: {
    flex: 1,
    gap: 2,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two - 2,
  },
  nameLine: {
    flexShrink: 1,
    fontSize: 14,
  },
  name: {
    fontSize: 14,
  },
  meta: {
    fontSize: 12,
    fontFamily: Fonts.regular,
    fontVariant: ['tabular-nums'],
  },
  answered: {
    flexShrink: 1,
  },
  // No fixed lineHeight, like in chat: emotes draw past the line without growing it.
  body: {
    fontSize: 15,
  },
  italic: {
    fontStyle: 'italic',
  },
  deleted: {
    fontStyle: 'italic',
  },
  tag: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: Radius.sm,
  },
  tagText: {
    fontSize: 11,
    fontFamily: Fonts.semiBold,
  },
  replyButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: Spacing.one,
  },
  missing: {
    padding: Spacing.three - 4,
    fontSize: 14,
    fontFamily: Fonts.regular,
    fontStyle: 'italic',
  },
  empty: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    fontSize: 14,
    fontFamily: Fonts.regular,
    textAlign: 'center',
  },
})
