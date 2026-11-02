import * as Haptics from 'expo-haptics'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native'
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller'
import Animated, { FadeIn, FadeOut, useAnimatedStyle } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { EmoteCardSheet } from '@/components/cards/emote-card-sheet'
import { UserCardSheet } from '@/components/cards/user-card-sheet'
import {
  ChatComposer,
  type ChatComposerHandle,
  type ComposerReply,
} from '@/components/chat/chat-composer'
import { useChatDisplay } from '@/components/chat/chat-display'
import { AutomodSheet } from '@/components/chat/automod-sheet'
import { ComposerOverlaySlot, useComposerOverlayRef } from '@/components/chat/composer-overlay'
import { ChatRowView, JUMP_HIGHLIGHT_MS, type ChatPressHandlers } from '@/components/chat/chat-message-row'
import { EmotePicker } from '@/components/chat/emote-picker'
import { MessageActionsSheet } from '@/components/chat/message-actions-sheet'
import { ReplyThreadSheet } from '@/components/chat/reply-thread-sheet'
import { Icon } from '@/components/ui/icon'
import { Fonts, Spacing, type ThemeColors } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useChatMeta, useChatRows } from '@/hooks/chat/use-chat'
import { useTheme } from '@/hooks/use-theme'
import { chatStore, type ChatAutomodRow, type ChatMessageRow, type ChatRow } from '@/lib/chat/chat-store'
import { subscribeToChatMessageJumps, takeChatMessageJump } from '@/lib/chat/message-jump'
import { hasScope } from '@/lib/chat/moderation'
import { replyTargetFromMessage, replyTargetFromReply, type ReplyTarget } from '@/lib/chat/reply-threads'
import type { UserCardTarget } from '@/lib/chat/user-card'
import type { EmoteEntry } from '@/lib/emotes/emotes'

// How far from the newest message the user can drift before chat pauses.
const PAUSE_OFFSET = 48
// Rows render lazily, so a jump to an older message may take a few tries.
const JUMP_RETRIES = 6
const JUMP_RETRY_MS = 60

type Props = {
  channelLogin: string
  canSend: boolean
}

function rowKey(row: ChatRow) {
  return row.id
}

function ChatMessages({
  channelLogin,
  colors,
  onLongPress,
  onAutomodPress,
  onUserPress,
  onEmotePress,
  onReplyPress,
}: ChatPressHandlers & {
  channelLogin: string
  colors: ThemeColors
  onLongPress: (row: ChatMessageRow) => void
  onAutomodPress?: (row: ChatAutomodRow) => void
}) {
  const allRows = useChatRows(channelLogin)
  const display = useChatDisplay()
  const hideDeleted = display.deletedMessages === 'remove'
  const blocked = display.blocked
  // Deleted messages (when removed) and blocked users' messages aren't shown.
  const isHidden = useCallback(
    (row: ChatRow) =>
      row.kind === 'chat' &&
      ((hideDeleted && row.deleted) || (blocked !== null && blocked(row.message.userId, row.message.userName))),
    [blocked, hideDeleted]
  )
  const filtering = hideDeleted || blocked !== null
  const liveRows = useMemo(
    () => (filtering ? allRows.filter((row) => !isHidden(row)) : allRows),
    [allRows, filtering, isHidden]
  )
  const listRef = useRef<FlatList<ChatRow>>(null)
  // While the user reads older messages, freeze the list so it doesn't move.
  const [frozenRows, setFrozenRows] = useState<ChatRow[] | null>(null)

  // Paused chat keeps its rows but still shows deletions and AutoMod updates.
  const rowsById = useMemo(() => {
    if (!frozenRows) return null
    const byId = new Map<string, ChatRow>()
    for (const row of allRows) byId.set(row.id, row)
    return byId
  }, [allRows, frozenRows])

  const frozenLive = useMemo(() => {
    if (!frozenRows || !rowsById) return null
    let changed = false
    const next: ChatRow[] = []
    for (const row of frozenRows) {
      const live = rowsById.get(row.id) ?? row
      if (live !== row) changed = true
      if (isHidden(live)) {
        changed = true
        continue
      }
      next.push(live)
    }
    return changed ? next : frozenRows
  }, [frozenRows, rowsById, isHidden])

  const rows = frozenLive ?? liveRows

  const newCount = useMemo(() => {
    if (!frozenRows) return 0
    const newestFrozen = frozenRows[0]?.id
    if (!newestFrozen) return liveRows.length
    // Look in allRows so a hidden row still marks the boundary.
    const index = allRows.findIndex((row) => row.id === newestFrozen)
    if (index === -1) return liveRows.length
    if (!filtering) return index
    let count = 0
    for (let i = 0; i < index; i++) {
      if (!isHidden(allRows[i]!)) count++
    }
    return count
  }, [frozenRows, allRows, liveRows, filtering, isHidden])

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const offset = event.nativeEvent.contentOffset.y
      if (offset > PAUSE_OFFSET && !frozenRows) {
        setFrozenRows(liveRows)
      } else if (offset <= 4 && frozenRows) {
        setFrozenRows(null)
      }
    },
    [frozenRows, liveRows]
  )

  const jumpToLatest = useCallback(() => {
    setFrozenRows(null)
    listRef.current?.scrollToOffset({ offset: 0, animated: false })
  }, [])

  // Jumps from search: freeze chat on the message, centre it and flash it.
  const [jumpHighlight, setJumpHighlight] = useState<{ rowId: string; requestId: number } | null>(null)
  const liveRowsRef = useRef(liveRows)
  const jumpRetries = useRef(0)
  const jumpTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useLayoutEffect(() => {
    liveRowsRef.current = liveRows
  }, [liveRows])

  useEffect(() => {
    let frame = 0
    const consume = () => {
      const request = takeChatMessageJump(channelLogin)
      if (!request) return
      const snapshot = liveRowsRef.current
      const index = snapshot.findIndex((row) => row.id === request.messageId)
      if (index === -1) {
        chatStore.pushComposerNotice(channelLogin, {
          id: `${channelLogin}:jump-missing`,
          message: 'That message is no longer in chat.',
        })
        return
      }
      setFrozenRows(snapshot)
      setJumpHighlight({ rowId: request.messageId, requestId: request.id })
      jumpRetries.current = 0
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() =>
        listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: false })
      )
    }
    frame = requestAnimationFrame(consume)
    const unsubscribe = subscribeToChatMessageJumps(consume)
    return () => {
      cancelAnimationFrame(frame)
      unsubscribe()
      if (jumpTimer.current) clearTimeout(jumpTimer.current)
    }
  }, [channelLogin])

  useEffect(() => {
    if (!jumpHighlight) return
    const timer = setTimeout(() => {
      setJumpHighlight((current) => (current?.requestId === jumpHighlight.requestId ? null : current))
    }, JUMP_HIGHLIGHT_MS)
    return () => clearTimeout(timer)
  }, [jumpHighlight])

  // The row isn't laid out yet: scroll near where it should be so it renders, then try again.
  const handleScrollToIndexFailed = useCallback(
    (info: { index: number; averageItemLength: number }) => {
      listRef.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: false })
      if (jumpRetries.current >= JUMP_RETRIES) return
      jumpRetries.current += 1
      if (jumpTimer.current) clearTimeout(jumpTimer.current)
      jumpTimer.current = setTimeout(() => {
        listRef.current?.scrollToIndex({ index: info.index, viewPosition: 0.5, animated: false })
      }, JUMP_RETRY_MS)
    },
    []
  )

  const jumpRowId = jumpHighlight?.rowId ?? null
  const renderItem = useCallback(
    ({ item }: { item: ChatRow }) => (
      <ChatRowView
        row={item}
        colors={colors}
        onLongPress={onLongPress}
        onAutomodPress={onAutomodPress}
        onUserPress={onUserPress}
        onEmotePress={onEmotePress}
        onReplyPress={onReplyPress}
        jumpHighlighted={item.id === jumpRowId}
      />
    ),
    [colors, onLongPress, onAutomodPress, onUserPress, onEmotePress, onReplyPress, jumpRowId]
  )

  return (
    <View style={styles.messages}>
      <FlatList
        ref={listRef}
        data={rows}
        inverted
        keyExtractor={rowKey}
        renderItem={renderItem}
        extraData={jumpRowId}
        onScroll={handleScroll}
        onScrollToIndexFailed={handleScrollToIndexFailed}
        scrollEventThrottle={32}
        initialNumToRender={20}
        maxToRenderPerBatch={10}
        updateCellsBatchingPeriod={50}
        windowSize={7}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={styles.listContent}
        indicatorStyle="white"
      />

      {rows.length === 0 ? <EmptyChat colors={colors} /> : null}

      {frozenRows ? (
        <Animated.View
          entering={FadeIn.duration(150)}
          exiting={FadeOut.duration(150)}
          style={styles.pausedWrap}
          pointerEvents="box-none">
          <Pressable
            onPress={jumpToLatest}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.pausedPill,
              {
                backgroundColor: colors.backgroundElement,
                borderColor: colors.chromeButtonBorder,
                opacity: pressed ? 0.85 : 1,
              },
            ]}>
            <Icon name="down" size={15} color={colors.text} />
            <Text style={[styles.pausedText, { color: colors.text }]}>
              {newCount > 0
                ? `${newCount >= 200 ? '200+' : newCount} new message${newCount === 1 ? '' : 's'}`
                : 'Chat paused'}
            </Text>
          </Pressable>
        </Animated.View>
      ) : null}
    </View>
  )
}

function EmptyChat({ colors }: { colors: ThemeColors }) {
  const meta = useChatMeta()
  return (
    <View style={styles.empty} pointerEvents="none">
      {meta.connected ? (
        <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
          Waiting for messages…
        </Text>
      ) : (
        <ActivityIndicator color={colors.textSecondary} />
      )}
    </View>
  )
}

function ConnectionBanner({ colors }: { colors: ThemeColors }) {
  const meta = useChatMeta()
  if (meta.connected || !meta.hasConnected) return null
  return (
    <Animated.View
      entering={FadeIn.duration(200)}
      exiting={FadeOut.duration(200)}
      style={[styles.banner, { backgroundColor: colors.backgroundElement, borderBottomColor: colors.divider }]}>
      <Icon name="offline" size={14} color={colors.textSecondary} />
      <Text style={[styles.bannerText, { color: colors.textSecondary }]}>Reconnecting to Twitch…</Text>
    </Animated.View>
  )
}

/**
 * Lifts the pane above the keyboard. Android is edge-to-edge, so the window
 * no longer resizes for the keyboard; we pad by its height instead. The
 * composer already pads for the nav bar, so subtract that inset.
 */
function useKeyboardPadding() {
  const insets = useSafeAreaInsets()
  const { height } = useReanimatedKeyboardAnimation()
  return useAnimatedStyle(() => {
    const keyboard = -height.get()
    return { paddingBottom: keyboard > 0 ? Math.max(keyboard - insets.bottom + 6, 0) : 0 }
  })
}

export function ChatPane({ channelLogin, canSend }: Props) {
  const colors = useTheme()
  const { account, config } = usePeepochat()
  const canReply = canSend && config.chat.messageQuickActions.replyEnabled
  const canReviewAutomod = hasScope(account, 'moderator:manage:automod')
  const keyboardPadding = useKeyboardPadding()
  const composerRef = useRef<ChatComposerHandle>(null)
  const overlayRef = useComposerOverlayRef()
  const [reply, setReply] = useState<ComposerReply | null>(null)
  const [selected, setSelected] = useState<ChatMessageRow | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [userCard, setUserCard] = useState<UserCardTarget | null>(null)
  const [emoteCard, setEmoteCard] = useState<EmoteEntry | null>(null)
  const [automodId, setAutomodId] = useState<string | null>(null)
  const [thread, setThread] = useState<ReplyTarget | null>(null)
  const [replyChannel, setReplyChannel] = useState(channelLogin)

  // A reply only makes sense in the channel it was started in.
  if (replyChannel !== channelLogin) {
    setReplyChannel(channelLogin)
    setReply(null)
    setUserCard(null)
    setEmoteCard(null)
    setAutomodId(null)
    setThread(null)
    setSelected(null)
    setPickerOpen(false)
  }

  const handleAutomodPress = useCallback((row: ChatAutomodRow) => setAutomodId(row.id), [])

  const handleLongPress = useCallback((row: ChatMessageRow) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    setSelected(row)
  }, [])

  const handleMention = useCallback((displayName: string) => {
    composerRef.current?.insert(`@${displayName}`)
  }, [])

  const startReply = useCallback((target: ReplyTarget) => {
    setReply(target)
    setTimeout(() => composerRef.current?.focus(), 250)
  }, [])

  const handleReply = useCallback(
    (row: ChatMessageRow) => {
      setSelected(null)
      startReply(replyTargetFromMessage(row.message))
    },
    [startReply]
  )

  const handleReplyPress = useCallback((row: ChatMessageRow) => {
    if (row.message.reply) setThread(replyTargetFromReply(row.message.reply))
  }, [])

  const handleThreadSelect = useCallback(
    (target: ReplyTarget) => {
      setThread(null)
      startReply(target)
    },
    [startReply]
  )

  const handleThreadMention = useCallback((displayName: string) => {
    setThread(null)
    composerRef.current?.insert(`@${displayName}`)
  }, [])

  const handleMenuMention = useCallback((displayName: string) => {
    setSelected(null)
    composerRef.current?.insert(`@${displayName}`)
  }, [])

  if (!channelLogin) {
    return (
      <View style={[styles.root, styles.noChannel, { backgroundColor: colors.chatBackground }]}>
        <Text style={[styles.noChannelTitle, { color: colors.text }]}>No channels yet</Text>
        <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
          Open the sidebar and tap + to add a Twitch channel.
        </Text>
      </View>
    )
  }

  return (
    <Animated.View style={[styles.root, { backgroundColor: colors.chatBackground }, keyboardPadding]}>
      <ConnectionBanner colors={colors} />
      <View style={styles.messages}>
        <ChatMessages
          key={channelLogin}
          channelLogin={channelLogin}
          colors={colors}
          onLongPress={handleLongPress}
          onAutomodPress={canReviewAutomod ? handleAutomodPress : undefined}
          onUserPress={setUserCard}
          onEmotePress={setEmoteCard}
          onReplyPress={handleReplyPress}
        />
        <ComposerOverlaySlot overlayRef={overlayRef} />
      </View>
      <ChatComposer
        ref={composerRef}
        channelLogin={channelLogin}
        canSend={canSend}
        reply={reply}
        onCancelReply={() => setReply(null)}
        onRestoreReply={setReply}
        onOpenThread={setThread}
        onSent={() => setReply(null)}
        onOpenEmotes={() => setPickerOpen(true)}
        onOpenUserCard={setUserCard}
        overlayRef={overlayRef}
      />

      <MessageActionsSheet
        row={selected}
        channelLogin={channelLogin}
        canSend={canSend}
        onClose={() => setSelected(null)}
        onReply={handleReply}
        onMention={handleMenuMention}
      />

      <ReplyThreadSheet
        seed={thread}
        channelLogin={channelLogin}
        selectedId={reply?.messageId ?? null}
        onSelect={canReply ? handleThreadSelect : undefined}
        onMention={canSend ? handleThreadMention : undefined}
        onClose={() => setThread(null)}
      />

      <UserCardSheet
        target={userCard}
        channelLogin={channelLogin}
        onClose={() => setUserCard(null)}
        onMention={canSend ? handleMention : undefined}
      />
      <EmoteCardSheet emote={emoteCard} onClose={() => setEmoteCard(null)} />
      <AutomodSheet channelLogin={channelLogin} rowId={automodId} onClose={() => setAutomodId(null)} />

      <EmotePicker
        visible={pickerOpen}
        channelLogin={channelLogin}
        onClose={() => setPickerOpen(false)}
        onPick={(code) => composerRef.current?.insert(code)}
      />
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  messages: {
    flex: 1,
  },
  listContent: {
    paddingVertical: Spacing.two,
  },
  empty: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
  },
  emptyText: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: Fonts.regular,
    textAlign: 'center',
  },
  noChannel: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    padding: Spacing.four,
  },
  noChannelTitle: {
    fontSize: 18,
    fontFamily: Fonts.bold,
  },
  pausedWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: Spacing.three - 4,
    alignItems: 'center',
  },
  pausedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.three - 2,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    boxShadow: '0 4px 14px rgba(0,0,0,0.35)',
  },
  pausedText: {
    fontSize: 13,
    fontFamily: Fonts.semiBold,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  bannerText: {
    fontSize: 12,
    fontFamily: Fonts.medium,
  },
})
