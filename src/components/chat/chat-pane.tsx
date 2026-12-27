import { FlashList, type FlashListRef } from '@shopify/flash-list'
import * as Haptics from 'expo-haptics'
import {
  Activity,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Ref,
} from 'react'
import {
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type ViewInstance,
  type ViewProps,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native'
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller'
import Animated, {
  cancelAnimation,
  FadeIn,
  FadeOut,
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useAnimatedReaction,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated'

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
import { useChromeActions } from '@/components/chrome/chrome-actions'
import {
  SWIPE_HINT_SIZE,
  SWIPE_REPLY_DISTANCE,
  createSwipeRowStore,
  useMessageSwipe,
  type SwipeReplyHandler,
} from '@/components/chrome/message-swipe'
import { EmptyState } from '@/components/ui/empty-state'
import { SnackbarSlot } from '@/components/ui/snackbar'
import {
  ChatRowView,
  RowRaiseContext,
  JUMP_HIGHLIGHT_MS,
  type ChatPressHandlers,
  type RowSwipe,
} from '@/components/chat/chat-message-row'
import { EmotePicker } from '@/components/chat/emote-picker'
import { MessageActionsMenu, type MessageMenuTarget } from '@/components/chat/message-actions-menu'
import { ReplyThreadSheet } from '@/components/chat/reply-thread-sheet'
import { Icon } from '@/components/ui/icon'
import { MorphPressable } from '@/components/ui/morph-pressable'
import type { MenuAnchor, TouchPoint } from '@/components/ui/popover-menu'
import { Fonts, Motion, PressedOpacity, Shape, Spacing, type ThemeColors } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useBottomInset } from '@/hooks/use-bottom-inset'
import { useChatConnected, useChatReconnecting, useChatRows } from '@/hooks/chat/use-chat'
import { useTheme } from '@/hooks/use-theme'
import {
  chatStore,
  type ChatAutomodRow,
  type ChatMessageRow,
  type ChatRow,
} from '@/lib/chat/chat-store'
import { subscribeToChatMessageJumps, takeChatMessageJump } from '@/lib/chat/message-jump'
import { hasScope } from '@/lib/chat/moderation'
import {
  replyTargetFromMessage,
  replyTargetFromReply,
  type ReplyTarget,
} from '@/lib/chat/reply-threads'
import type { UserCardTarget } from '@/lib/chat/user-card'
import type { EmoteStack } from '@/lib/chat/message-tokens'
import { onUserSearchRequest } from '@/lib/search/user-search'

const PAUSE_OFFSET = 48
const NO_ANCHORING = { disabled: true } as const
// The list remounts per channel. FlashList's default first draw adds two rows
// per pass, each pass blocking before the first frame; fill the screen in one.
const LIST_OVERRIDES = { initialDrawBatchSize: 64 }
const KEPT_LISTS = 3
const SMOOTH_JUMP_SCREENS = 1.5
const SMOOTH_JUMP_TIMEOUT_MS = 800
const PAUSED_PILL_HEIGHT = 40
const PAUSED_PILL_BOTTOM = Spacing.three - 4

type Props = {
  channelLogin: string
  canSend: boolean
  focused: boolean
  split: boolean
  onFocus: () => void
}

function rowKey(row: ChatRow) {
  return row.id
}

function rowType(row: ChatRow) {
  if (row.kind === 'notice') return `notice:${row.message.event}`
  if (row.kind === 'chat' && (row.suspicious || (row.message.flags.isFirst && !row.historical)))
    return 'chat:callout'
  return row.kind
}

type Selection = { id: string | null; active: boolean }

const NO_SELECTION: Selection = { id: null, active: false }

function ChatCell({
  index: _index,
  style,
  children,
  ...props
}: ViewProps & { index: number; ref?: Ref<ViewInstance> }) {
  const [raised, setRaised] = useState(false)
  return (
    <View {...props} style={raised ? [style, styles.raisedCell] : style}>
      <RowRaiseContext.Provider value={setRaised}>{children}</RowRaiseContext.Provider>
    </View>
  )
}

type ListSwipe = {
  row: RowSwipe
  onTouchRow: (row: ChatRow) => void
}

function ChatMessages({
  channelLogin,
  colors,
  selection,
  swipe,
  showSnackbars,
  onLongPress,
  onAutomodPress,
  onUserPress,
  onEmotePress,
  onReplyPress,
}: ChatPressHandlers & {
  channelLogin: string
  colors: ThemeColors
  selection: Selection
  swipe: ListSwipe | null
  showSnackbars: boolean
  onLongPress: (row: ChatMessageRow, anchor?: MenuAnchor, touch?: TouchPoint) => void
  onAutomodPress?: (row: ChatAutomodRow) => void
}) {
  const allRows = useChatRows(channelLogin)
  const display = useChatDisplay()
  const hideDeleted = display.deletedMessages === 'remove'
  const blocked = display.blocked
  const isHidden = useCallback(
    (row: ChatRow) =>
      row.kind === 'chat' &&
      ((hideDeleted && row.deleted) ||
        (blocked !== null && blocked(row.message.userId, row.message.userName))),
    [blocked, hideDeleted],
  )
  const filtering = hideDeleted || blocked !== null
  const liveRows = useMemo(
    () => (filtering ? allRows.filter((row) => !isHidden(row)) : allRows),
    [allRows, filtering, isHidden],
  )
  const listRef = useRef<FlashListRef<ChatRow>>(null)
  const [frozenRows, setFrozenRows] = useState<ChatRow[] | null>(null)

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

  const finishCatchUp = useCallback(() => {
    if (!stopCatchingUp()) return
    pausedRef.current = false
    setFrozenRows(null)
    if (offsetRef.current > 4) {
      jumpingRef.current = true
      listRef.current?.scrollToOffset({ offset: 0, animated: false })
    }
  }, [stopCatchingUp])

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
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
    },
    [finishCatchUp],
  )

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
    [],
  )

  const [jumpHighlight, setJumpHighlight] = useState<{ rowId: string; requestId: number } | null>(
    null,
  )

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
      frame = requestAnimationFrame(() => {
        void listRef.current
          ?.scrollToIndex({ index, viewPosition: 0.5, animated: false })
          .catch(() => {})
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
      setJumpHighlight((current) =>
        current?.requestId === jumpHighlight.requestId ? null : current,
      )
    }, JUMP_HIGHLIGHT_MS)
    return () => clearTimeout(timer)
  }, [jumpHighlight])

  const jumpRowId = jumpHighlight?.rowId ?? null
  const selectedId = selection.id
  const selectionActive = selection.active
  const extraData = useMemo(
    () => ({ jumpRowId, selectedId, selectionActive, swipe }),
    [jumpRowId, selectedId, selectionActive, swipe],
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
        onTouchRow={swipe?.onTouchRow}
        swipe={swipe?.row}
        jumpHighlighted={item.id === jumpRowId}
        selected={item.id === selectedId ? selectionActive : undefined}
      />
    ),
    [
      swipe,
      colors,
      onLongPress,
      onAutomodPress,
      onUserPress,
      onEmotePress,
      onReplyPress,
      jumpRowId,
      selectedId,
      selectionActive,
    ],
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
        CellRendererComponent={ChatCell}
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

      {rows.length === 0 ? <EmptyChat channelLogin={channelLogin} /> : null}

      {showSnackbars ? (
        <SnackbarSlot
          behind
          bottom={
            frozenRows && !catchingUp
              ? PAUSED_PILL_BOTTOM + PAUSED_PILL_HEIGHT + Spacing.two
              : Spacing.two
          }
        />
      ) : null}

      {frozenRows && !catchingUp ? (
        <Animated.View
          entering={FadeIn.duration(150)}
          exiting={FadeOut.duration(150)}
          style={styles.pausedWrap}
          pointerEvents="box-none"
        >
          <MorphPressable
            onPress={jumpToLatest}
            accessibilityRole="button"
            radius={PAUSED_PILL_HEIGHT / 2}
            pressedRadius={Shape.medium}
            style={({ pressed }) => [
              styles.pausedPill,
              {
                backgroundColor: colors.primaryContainer,
                opacity: pressed ? PressedOpacity.filled : 1,
              },
            ]}
          >
            <Icon name="down" size={16} color={colors.onPrimaryContainer} />
            <Text style={[styles.pausedText, { color: colors.onPrimaryContainer }]}>
              {newCount > 0
                ? `${newCount >= 200 ? '200+' : newCount} new message${newCount === 1 ? '' : 's'}`
                : 'Chat paused'}
            </Text>
          </MorphPressable>
        </Animated.View>
      ) : null}
    </View>
  )
}

function EmptyChat({ channelLogin }: { channelLogin: string }) {
  const connected = useChatConnected()
  return (
    <EmptyState
      icon="chat"
      title="No messages yet"
      message={
        connected
          ? 'Messages will appear here once chat activity starts.'
          : `Connecting to #${channelLogin}…`
      }
      style={StyleSheet.absoluteFill}
    />
  )
}

function NoChannels() {
  const chrome = useChromeActions()
  return (
    <EmptyState
      icon="chat"
      title="No channels yet"
      message="Add a Twitch channel to start chatting. You can add more from the sidebar later."
      action={
        chrome ? { label: 'Add channel', icon: 'add', onPress: chrome.openAddChannel } : undefined
      }
    />
  )
}

function ConnectionBanner({ colors }: { colors: ThemeColors }) {
  const reconnecting = useChatReconnecting()
  if (!reconnecting) return null
  return (
    <Animated.View
      entering={FadeIn.duration(200)}
      exiting={FadeOut.duration(200)}
      style={[
        styles.banner,
        { backgroundColor: colors.backgroundElement, borderBottomColor: colors.divider },
      ]}
    >
      <Icon name="offline" size={14} color={colors.textSecondary} />
      <Text style={[styles.bannerText, { color: colors.textSecondary }]}>
        Reconnecting to Twitch…
      </Text>
    </Animated.View>
  )
}

/**
 * Lifts the pane above the keyboard. Android is edge-to-edge, so the window
 * no longer resizes for the keyboard; we pad by its height instead. The
 * composer already pads for the nav bar, so subtract that inset.
 */
function useKeyboardPadding() {
  const bottomInset = useBottomInset()
  const { height } = useReanimatedKeyboardAnimation()
  return useAnimatedStyle(() => {
    const keyboard = -height.get()
    return { paddingBottom: keyboard > 0 ? Math.max(keyboard - bottomInset + 6, 0) : 0 }
  })
}

export function ChatPane({ channelLogin, canSend, focused, split, onFocus }: Props) {
  const colors = useTheme()
  const { account, config, channels } = usePeepochat()
  const [recentLogins, setRecentLogins] = useState<string[]>(() =>
    channelLogin ? [channelLogin] : [],
  )
  const keptLists = split ? 1 : KEPT_LISTS
  if (channelLogin && (recentLogins[0] !== channelLogin || recentLogins.length > keptLists)) {
    setRecentLogins(
      [channelLogin, ...recentLogins.filter((login) => login !== channelLogin)].slice(0, keptLists),
    )
  }
  const keptLogins = useMemo(
    () =>
      [...recentLogins]
        .sort()
        .filter(
          (login) => login === channelLogin || channels.some((channel) => channel.login === login),
        ),
    [channelLogin, channels, recentLogins],
  )
  const canReply = canSend && config.chat.messageQuickActions.replyEnabled
  const canReviewAutomod = hasScope(account, 'moderator:manage:automod')
  const keyboardPadding = useKeyboardPadding()
  const bottomInset = useBottomInset()
  const composerRef = useRef<ChatComposerHandle>(null)
  const overlayRef = useComposerOverlayRef()
  const [reply, setReply] = useState<ComposerReply | null>(null)
  const [selected, setSelected] = useState<MessageMenuTarget | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selection = useMemo<Selection>(
    () => ({ id: selectedId, active: selected !== null }),
    [selectedId, selected],
  )
  const [pickerOpen, setPickerOpen] = useState(false)
  const [userCard, setUserCard] = useState<UserCardTarget | null>(null)
  const [emoteCard, setEmoteCard] = useState<EmoteStack | null>(null)
  const [automodId, setAutomodId] = useState<string | null>(null)
  const [thread, setThread] = useState<ReplyTarget | null>(null)
  const [replyChannel, setReplyChannel] = useState(channelLogin)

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

  useEffect(
    () =>
      onUserSearchRequest(() => {
        setUserCard(null)
        setThread(null)
      }),
    [],
  )

  const messageSwipe = useMessageSwipe()
  const fallbackOffset = useSharedValue(0)
  const fallbackEligible = useSharedValue(false)
  const swipeOffset = messageSwipe?.offset ?? fallbackOffset
  const swipeEligible = messageSwipe?.eligible ?? fallbackEligible
  const swipeReply = messageSwipe !== null && config.chat.swipeLeftAction === 'reply'
  const touchedRow = useRef<ChatMessageRow | null>(null)
  const swipingRow = useRef<ChatMessageRow | null>(null)
  const [swipeRows] = useState(createSwipeRowStore)
  const swipeArmed = useSharedValue(0)
  useAnimatedReaction(
    () => -swipeOffset.get() >= SWIPE_REPLY_DISTANCE,
    (armed, previous) => {
      if (armed !== previous) swipeArmed.set(withSpring(armed ? 1 : 0, Motion.fastSpatial))
    },
  )
  const swipeRowStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: swipeOffset.get() }],
  }))
  const swipeHintStyle = useAnimatedStyle(() => {
    const pull = Math.max(0, -swipeOffset.get())
    const armed = swipeArmed.get()
    return {
      opacity: interpolate(
        pull,
        [SWIPE_REPLY_DISTANCE * 0.25, SWIPE_REPLY_DISTANCE * 0.7],
        [0, 1],
        'clamp',
      ),
      borderRadius: interpolate(armed, [0, 1], [SWIPE_HINT_SIZE / 2, Shape.medium]),
      backgroundColor: interpolateColor(
        armed,
        [0, 1],
        [colors.secondaryContainer, colors.primaryContainer],
      ),
      transform: [
        { translateX: (SWIPE_REPLY_DISTANCE - pull) / 2 },
        {
          scale: interpolate(pull, [0, SWIPE_REPLY_DISTANCE], [0.5, 1], 'clamp') + armed * 0.12,
        },
        { rotate: `${interpolate(armed, [0, 1], [-30, 0])}deg` },
      ],
    }
  })
  const swipeIconStyle = useAnimatedStyle(() => ({
    opacity: 1 - swipeArmed.get(),
  }))
  const swipeArmedIconStyle = useAnimatedStyle(() => ({
    opacity: swipeArmed.get(),
  }))
  const handleTouchRow = useCallback(
    (row: ChatRow) => {
      const eligible = canSend && row.kind === 'chat' && !row.deleted
      touchedRow.current = eligible ? row : null
      swipeEligible.set(eligible)
      if (!eligible || swipeRows.get() === row.id) return
      cancelAnimation(swipeOffset)
      swipeOffset.set(0)
      swipeRows.set(row.id)
    },
    [canSend, swipeEligible, swipeOffset, swipeRows],
  )
  const swipeHandler = useRef<SwipeReplyHandler | null>(null)
  const beginTouch = useCallback(() => {
    touchedRow.current = null
    swipeEligible.set(false)
    if (swipeHandler.current) messageSwipe?.claim(swipeHandler.current)
  }, [messageSwipe, swipeEligible])
  const listSwipe = useMemo<ListSwipe | null>(
    () =>
      swipeReply
        ? {
            row: {
              styles: {
                row: swipeRowStyle,
                hint: swipeHintStyle,
                icon: swipeIconStyle,
                armedIcon: swipeArmedIconStyle,
              },
              rows: swipeRows,
            },
            onTouchRow: handleTouchRow,
          }
        : null,
    [
      handleTouchRow,
      swipeArmedIconStyle,
      swipeHintStyle,
      swipeIconStyle,
      swipeReply,
      swipeRows,
      swipeRowStyle,
    ],
  )

  const handleAutomodPress = useCallback((row: ChatAutomodRow) => setAutomodId(row.id), [])

  const handleLongPress = useCallback(
    (row: ChatMessageRow, anchor?: MenuAnchor, touch?: TouchPoint) => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
      setSelected({ row, anchor: anchor ?? null, touch: touch ?? null })
      setSelectedId(row.id)
    },
    [],
  )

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
    [startReply],
  )

  useEffect(() => {
    if (!messageSwipe || !swipeReply) return
    const handler: SwipeReplyHandler = {
      begin: () => {
        swipingRow.current = canSend ? touchedRow.current : null
        return swipingRow.current !== null
      },
      end: (commit) => {
        const row = swipingRow.current
        swipingRow.current = null
        if (!commit || !row) return
        setSelected(null)
        startReply(replyTargetFromMessage(row.message))
      },
      cancel: () => {
        touchedRow.current = null
        swipingRow.current = null
        swipeRows.set(null)
      },
    }
    swipeHandler.current = handler
    return () => {
      swipeHandler.current = null
      messageSwipe.release(handler)
    }
  }, [canSend, messageSwipe, startReply, swipeReply, swipeRows])

  const handleReplyPress = useCallback((row: ChatMessageRow) => {
    if (row.message.reply) setThread(replyTargetFromReply(row.message.reply))
  }, [])

  const handleThreadSelect = useCallback(
    (target: ReplyTarget) => {
      setThread(null)
      startReply(target)
    },
    [startReply],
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
      <View style={[styles.root, { backgroundColor: colors.chatBackground }]}>
        <NoChannels />
        <SnackbarSlot behind bottom={Math.max(bottomInset, Spacing.two) + Spacing.three} />
      </View>
    )
  }

  return (
    <Animated.View
      style={[styles.root, { backgroundColor: colors.chatBackground }, keyboardPadding]}
      onTouchStartCapture={swipeReply ? beginTouch : undefined}
    >
      <ConnectionBanner colors={colors} />
      <View style={styles.messages}>
        {keptLogins.map((login) => (
          <Activity key={login} mode={login === channelLogin ? 'visible' : 'hidden'}>
            <ChatMessages
              channelLogin={login}
              colors={colors}
              selection={login === channelLogin ? selection : NO_SELECTION}
              swipe={listSwipe}
              showSnackbars={focused}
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
        onFocus={onFocus}
        overlayRef={overlayRef}
      />

      <MessageActionsMenu
        target={selected}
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
      <EmoteCardSheet stack={emoteCard} onClose={() => setEmoteCard(null)} />
      <AutomodSheet
        channelLogin={channelLogin}
        rowId={automodId}
        onClose={() => setAutomodId(null)}
      />

      <EmotePicker
        visible={pickerOpen}
        channelLogin={channelLogin}
        onClose={() => setPickerOpen(false)}
        onPick={(code) => composerRef.current?.insert(code)}
        onInspect={(emote) => setEmoteCard({ emote, overlays: null })}
      />
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  raisedCell: {
    zIndex: 1,
  },
  root: {
    flex: 1,
  },
  messages: {
    flex: 1,
  },
  listContent: {
    paddingVertical: Spacing.two,
  },
  pausedWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: PAUSED_PILL_BOTTOM,
    alignItems: 'center',
  },
  pausedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.three - 2,
    height: PAUSED_PILL_HEIGHT,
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
