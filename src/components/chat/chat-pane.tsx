import { FlashList, type FlashListRef } from '@shopify/flash-list'
import * as Haptics from 'expo-haptics'
import { Activity, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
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
import { useChatConnected, useChatReconnecting, useChatRows } from '@/hooks/chat/use-chat'
import { useTheme } from '@/hooks/use-theme'
import { chatStore, type ChatAutomodRow, type ChatMessageRow, type ChatRow } from '@/lib/chat/chat-store'
import { subscribeToChatMessageJumps, takeChatMessageJump } from '@/lib/chat/message-jump'
import { hasScope } from '@/lib/chat/moderation'
import { replyTargetFromMessage, replyTargetFromReply, type ReplyTarget } from '@/lib/chat/reply-threads'
import type { UserCardTarget } from '@/lib/chat/user-card'
import type { EmoteEntry } from '@/lib/emotes/emotes'
import { onUserSearchRequest } from '@/lib/search/user-search'

// How far from the newest message the user can drift before chat pauses.
const PAUSE_OFFSET = 48
// The list keeps its own scroll position when rows arrive; chat pauses instead.
const NO_ANCHORING = { disabled: true } as const
// The list remounts per channel. FlashList's default first draw adds two rows
// per pass, each pass blocking before the first frame; fill the screen in one.
const LIST_OVERRIDES = { initialDrawBatchSize: 64 }
/** Recently viewed channels keep their list mounted (hidden) so switching back is instant. */
const KEPT_LISTS = 3
/** Jumping to the latest messages scrolls smoothly when they're within this many screens. */
const SMOOTH_JUMP_SCREENS = 1.5
/** Give up on the smooth scroll and jump if it hasn't arrived by now. */
const SMOOTH_JUMP_TIMEOUT_MS = 800

type Props = {
  channelLogin: string
  canSend: boolean
}

function rowKey(row: ChatRow) {
  return row.id
}

// Rows are recycled between items of the same type, which share a layout.
// Messages in a callout (first message, suspicious user) nest differently.
function rowType(row: ChatRow) {
  if (row.kind === 'notice') return `notice:${row.message.event}`
  if (row.kind === 'chat' && (row.suspicious || (row.message.flags.isFirst && !row.historical))) return 'chat:callout'
  return row.kind
}

/** The long-pressed message, and whether its actions sheet is still open. */
type Selection = { id: string | null; active: boolean }

function ChatMessages({
  channelLogin,
  colors,
  selection,
  onLongPress,
  onAutomodPress,
  onUserPress,
  onEmotePress,
  onReplyPress,
}: ChatPressHandlers & {
  channelLogin: string
  colors: ThemeColors
  selection: Selection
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
  const listRef = useRef<FlashListRef<ChatRow>>(null)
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

  // Read through refs so the list's props don't change with every batch of
  // new messages; while paused, the list then doesn't re-render at all.
  const liveRowsRef = useRef(liveRows)
  const pausedRef = useRef(false)
  const jumpingRef = useRef(false)
  const offsetRef = useRef(0)
  const heightRef = useRef(0)
  // Scrolling smoothly down to the latest messages; chat stays paused until it arrives.
  const catchingUpRef = useRef(false)
  const catchUpTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [catchingUp, setCatchingUp] = useState(false)
  useLayoutEffect(() => {
    liveRowsRef.current = liveRows
    pausedRef.current = frozenRows !== null
  }, [liveRows, frozenRows])

  const stopCatchingUp = useCallback(() => {
    if (catchUpTimer.current) clearTimeout(catchUpTimer.current)
    catchUpTimer.current = null
    if (!catchingUpRef.current) return false
    catchingUpRef.current = false
    setCatchingUp(false)
    return true
  }, [])

  // Unpause once the smooth scroll lands. The newest messages then come in
  // at the bottom, as they do in live chat.
  const finishCatchUp = useCallback(() => {
    if (!stopCatchingUp()) return
    pausedRef.current = false
    setFrozenRows(null)
    if (offsetRef.current > 4) {
      jumpingRef.current = true
      listRef.current?.scrollToOffset({ offset: 0, animated: false })
    }
  }, [stopCatchingUp])

  const handleScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const offset = event.nativeEvent.contentOffset.y
    offsetRef.current = offset
    if (catchingUpRef.current) {
      if (offset <= 4) finishCatchUp()
      return
    }
    // Events from a fling can still arrive after jumping to the latest
    // messages; don't let them pause chat again.
    if (jumpingRef.current) {
      if (offset <= 4) jumpingRef.current = false
      return
    }
    if (offset > PAUSE_OFFSET && !pausedRef.current) {
      pausedRef.current = true
      setFrozenRows(liveRowsRef.current)
    } else if (offset <= 4 && pausedRef.current) {
      pausedRef.current = false
      setFrozenRows(null)
    }
  }, [finishCatchUp])

  // Grabbing the list stops a smooth jump; chat stays paused where it is.
  const clearJump = useCallback(() => {
    jumpingRef.current = false
    stopCatchingUp()
  }, [stopCatchingUp])

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    heightRef.current = event.nativeEvent.layout.height
  }, [])

  const jumpToLatest = useCallback(() => {
    if (catchingUpRef.current) return
    const offset = offsetRef.current
    // Already at the bottom (e.g. after a jump from search) there's nothing to scroll.
    if (offset > 4 && offset <= heightRef.current * SMOOTH_JUMP_SCREENS) {
      catchingUpRef.current = true
      setCatchingUp(true)
      listRef.current?.scrollToOffset({ offset: 0, animated: true })
      catchUpTimer.current = setTimeout(finishCatchUp, SMOOTH_JUMP_TIMEOUT_MS)
      return
    }
    jumpingRef.current = true
    pausedRef.current = false
    setFrozenRows(null)
    listRef.current?.scrollToOffset({ offset: 0, animated: false })
  }, [finishCatchUp])

  // Hidden for another channel: come back at the latest messages, as a fresh list would.
  useLayoutEffect(
    () => () => {
      jumpingRef.current = false
      if (catchUpTimer.current) clearTimeout(catchUpTimer.current)
      catchUpTimer.current = null
      catchingUpRef.current = false
      setCatchingUp(false)
      if (!pausedRef.current) return
      pausedRef.current = false
      setFrozenRows(null)
      listRef.current?.scrollToOffset({ offset: 0, animated: false })
    },
    []
  )

  // Jumps from search: freeze chat on the message, centre it and flash it.
  const [jumpHighlight, setJumpHighlight] = useState<{ rowId: string; requestId: number } | null>(null)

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
      pausedRef.current = true
      setFrozenRows(snapshot)
      setJumpHighlight({ rowId: request.messageId, requestId: request.id })
      cancelAnimationFrame(frame)
      // Wait for the frozen rows to render. Rows that haven't been measured
      // yet are estimated, then corrected as they lay out.
      frame = requestAnimationFrame(() => {
        void listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: false }).catch(() => {})
      })
    }
    frame = requestAnimationFrame(consume)
    const unsubscribe = subscribeToChatMessageJumps(consume)
    return () => {
      cancelAnimationFrame(frame)
      unsubscribe()
    }
  }, [channelLogin])

  useEffect(() => {
    if (!jumpHighlight) return
    const timer = setTimeout(() => {
      setJumpHighlight((current) => (current?.requestId === jumpHighlight.requestId ? null : current))
    }, JUMP_HIGHLIGHT_MS)
    return () => clearTimeout(timer)
  }, [jumpHighlight])

  const jumpRowId = jumpHighlight?.rowId ?? null
  const selectedId = selection.id
  const selectionActive = selection.active
  const extraData = useMemo(
    () => ({ jumpRowId, selectedId, selectionActive }),
    [jumpRowId, selectedId, selectionActive]
  )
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
        selected={item.id === selectedId ? selectionActive : undefined}
      />
    ),
    [colors, onLongPress, onAutomodPress, onUserPress, onEmotePress, onReplyPress, jumpRowId, selectedId, selectionActive]
  )

  return (
    <View style={styles.messages} onLayout={handleLayout}>
      <FlashList
        ref={listRef}
        data={rows}
        inverted
        keyExtractor={rowKey}
        getItemType={rowType}
        renderItem={renderItem}
        extraData={extraData}
        onScroll={handleScroll}
        onScrollBeginDrag={clearJump}
        // Throttled events can drop the one for jumping to the latest
        // messages mid-fling, leaving the list drawn for the old position.
        scrollEventThrottle={16}
        maintainVisibleContentPosition={NO_ANCHORING}
        overrideProps={LIST_OVERRIDES}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={styles.listContent}
        indicatorStyle="white"
      />

      {rows.length === 0 ? <EmptyChat channelLogin={channelLogin} colors={colors} /> : null}

      {frozenRows && !catchingUp ? (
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

function EmptyChat({ channelLogin, colors }: { channelLogin: string; colors: ThemeColors }) {
  const connected = useChatConnected()
  return (
    <View style={styles.empty} pointerEvents="none">
      <View style={[styles.emptyIcon, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
        <Icon name="chat" size={20} color={colors.textSecondary} />
      </View>
      <Text style={[styles.emptyTitle, { color: colors.text }]}>No messages yet</Text>
      <Text style={[styles.emptyText, styles.emptyDescription, { color: colors.textSecondary }]}>
        {connected
          ? 'Messages will appear here once chat activity starts.'
          : `Connecting to #${channelLogin}…`}
      </Text>
    </View>
  )
}

function ConnectionBanner({ colors }: { colors: ThemeColors }) {
  const reconnecting = useChatReconnecting()
  if (!reconnecting) return null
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
  const { account, config, channels } = usePeepochat()
  const [recentLogins, setRecentLogins] = useState<string[]>(() => (channelLogin ? [channelLogin] : []))
  if (channelLogin && recentLogins[0] !== channelLogin) {
    setRecentLogins([channelLogin, ...recentLogins.filter((login) => login !== channelLogin)].slice(0, KEPT_LISTS))
  }
  // Stable order, so switching only hides and shows lists instead of moving them.
  const keptLogins = useMemo(
    () =>
      [...recentLogins]
        .sort()
        .filter((login) => login === channelLogin || channels.some((channel) => channel.login === login)),
    [channelLogin, channels, recentLogins]
  )
  const canReply = canSend && config.chat.messageQuickActions.replyEnabled
  const canReviewAutomod = hasScope(account, 'moderator:manage:automod')
  const keyboardPadding = useKeyboardPadding()
  const composerRef = useRef<ChatComposerHandle>(null)
  const overlayRef = useComposerOverlayRef()
  const [reply, setReply] = useState<ComposerReply | null>(null)
  const [selected, setSelected] = useState<ChatMessageRow | null>(null)
  // Stays on the last long-pressed message so its tint can fade out after the sheet closes.
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selection = useMemo<Selection>(() => ({ id: selectedId, active: selected !== null }), [selectedId, selected])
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

  // Search opens under modal sheets, so close the ones a user card can sit on.
  useEffect(
    () =>
      onUserSearchRequest(() => {
        setUserCard(null)
        setThread(null)
      }),
    []
  )

  const handleAutomodPress = useCallback((row: ChatAutomodRow) => setAutomodId(row.id), [])

  const handleLongPress = useCallback((row: ChatMessageRow) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    setSelected(row)
    setSelectedId(row.id)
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
        {keptLogins.map((login) => (
          <Activity key={login} mode={login === channelLogin ? 'visible' : 'hidden'}>
            <ChatMessages
              channelLogin={login}
              colors={colors}
              selection={selection}
              onLongPress={handleLongPress}
              onAutomodPress={canReviewAutomod ? handleAutomodPress : undefined}
              onUserPress={setUserCard}
              onEmotePress={setEmoteCard}
              onReplyPress={handleReplyPress}
            />
          </Activity>
        ))}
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
        onInspect={setEmoteCard}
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
  emptyIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.two,
  },
  emptyTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontFamily: Fonts.medium,
  },
  emptyDescription: {
    maxWidth: 280,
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
