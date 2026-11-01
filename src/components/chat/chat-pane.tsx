import * as Clipboard from 'expo-clipboard'
import * as Haptics from 'expo-haptics'
import { useCallback, useMemo, useRef, useState } from 'react'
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
import { ComposerOverlaySlot, useComposerOverlayRef } from '@/components/chat/composer-overlay'
import { ChatRowView, type ChatPressHandlers } from '@/components/chat/chat-message-row'
import { EmotePicker } from '@/components/chat/emote-picker'
import { Icon } from '@/components/ui/icon'
import { Sheet } from '@/components/ui/sheet'
import { SheetMenu, type SheetMenuItem } from '@/components/ui/sheet-menu'
import { ChatMetrics, Fonts, Spacing, type ThemeColors } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useChatMeta, useChatRows } from '@/hooks/chat/use-chat'
import { useTheme } from '@/hooks/use-theme'
import type { ChatMessageRow, ChatRow } from '@/lib/chat/chat-store'
import type { UserCardTarget } from '@/lib/chat/user-card'
import type { EmoteEntry } from '@/lib/emotes/emotes'

// How far from the newest message the user can drift before chat pauses.
const PAUSE_OFFSET = 48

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
  onUserPress,
  onEmotePress,
}: ChatPressHandlers & {
  channelLogin: string
  colors: ThemeColors
  onLongPress: (row: ChatMessageRow) => void
}) {
  const allRows = useChatRows(channelLogin)
  const hideDeleted = useChatDisplay().deletedMessages === 'remove'
  const liveRows = useMemo(
    () => (hideDeleted ? allRows.filter((row) => row.kind !== 'chat' || !row.deleted) : allRows),
    [allRows, hideDeleted]
  )
  const listRef = useRef<FlatList<ChatRow>>(null)
  // While the user reads older messages, freeze the list so it doesn't move.
  const [frozenRows, setFrozenRows] = useState<ChatRow[] | null>(null)
  const rows = frozenRows ?? liveRows

  const newCount = useMemo(() => {
    if (!frozenRows) return 0
    const newestFrozen = frozenRows[0]?.id
    if (!newestFrozen) return liveRows.length
    const index = liveRows.findIndex((row) => row.id === newestFrozen)
    return index === -1 ? liveRows.length : index
  }, [frozenRows, liveRows])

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

  const renderItem = useCallback(
    ({ item }: { item: ChatRow }) => (
      <ChatRowView
        row={item}
        colors={colors}
        onLongPress={onLongPress}
        onUserPress={onUserPress}
        onEmotePress={onEmotePress}
      />
    ),
    [colors, onLongPress, onUserPress, onEmotePress]
  )

  return (
    <View style={styles.messages}>
      <FlatList
        ref={listRef}
        data={rows}
        inverted
        keyExtractor={rowKey}
        renderItem={renderItem}
        onScroll={handleScroll}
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
  const quickActions = usePeepochat().config.chat.messageQuickActions
  const keyboardPadding = useKeyboardPadding()
  const composerRef = useRef<ChatComposerHandle>(null)
  const overlayRef = useComposerOverlayRef()
  const [reply, setReply] = useState<ComposerReply | null>(null)
  const [selected, setSelected] = useState<ChatMessageRow | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [userCard, setUserCard] = useState<UserCardTarget | null>(null)
  const [emoteCard, setEmoteCard] = useState<EmoteEntry | null>(null)
  const [replyChannel, setReplyChannel] = useState(channelLogin)

  // A reply only makes sense in the channel it was started in.
  if (replyChannel !== channelLogin) {
    setReplyChannel(channelLogin)
    setReply(null)
    setUserCard(null)
    setEmoteCard(null)
  }

  const handleLongPress = useCallback((row: ChatMessageRow) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    setSelected(row)
  }, [])

  const handleMention = useCallback((displayName: string) => {
    composerRef.current?.insert(`@${displayName}`)
  }, [])

  const actions: SheetMenuItem[] = []
  if (selected) {
    if (canSend && !selected.deleted) {
      if (quickActions.replyEnabled) actions.push({ key: 'reply', label: 'Reply', icon: 'reply' })
      actions.push({ key: 'mention', label: `Mention @${selected.message.displayName}`, icon: 'add' })
    }
    if (quickActions.copyEnabled) actions.push({ key: 'copy', label: 'Copy message', icon: 'copy' })
  }

  const handleAction = (key: string) => {
    if (!selected) return
    const { message } = selected
    setSelected(null)
    if (key === 'reply') {
      setReply({ messageId: message.id, displayName: message.displayName, text: message.text })
      setTimeout(() => composerRef.current?.focus(), 250)
    } else if (key === 'mention') {
      composerRef.current?.insert(`@${message.displayName}`)
    } else if (key === 'copy') {
      void Clipboard.setStringAsync(message.text)
    }
  }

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
          onUserPress={setUserCard}
          onEmotePress={setEmoteCard}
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
        onSent={() => setReply(null)}
        onOpenEmotes={() => setPickerOpen(true)}
        onOpenUserCard={setUserCard}
        overlayRef={overlayRef}
      />

      <Sheet visible={selected !== null} onClose={() => setSelected(null)}>
        {selected ? (
          <View style={styles.preview}>
            <Text style={[styles.previewName, { color: colors.text }]}>{selected.message.displayName}</Text>
            <Text style={[styles.previewText, { color: colors.textSecondary }]} numberOfLines={3}>
              {selected.message.text}
            </Text>
          </View>
        ) : null}
        <SheetMenu items={actions} onSelect={handleAction} />
      </Sheet>

      <UserCardSheet
        target={userCard}
        channelLogin={channelLogin}
        onClose={() => setUserCard(null)}
        onMention={canSend ? handleMention : undefined}
      />
      <EmoteCardSheet emote={emoteCard} onClose={() => setEmoteCard(null)} />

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
  preview: {
    paddingHorizontal: Spacing.four - 4,
    paddingBottom: Spacing.two,
    gap: 2,
  },
  previewName: {
    fontSize: 15,
    fontFamily: Fonts.semiBold,
  },
  previewText: {
    fontSize: ChatMetrics.fontSize,
    lineHeight: ChatMetrics.lineHeight,
    fontFamily: Fonts.regular,
  },
})
