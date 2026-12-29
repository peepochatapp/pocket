import * as Haptics from 'expo-haptics'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import {
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollView as RNScrollView,
  type StyleProp,
  type ViewInstance,
  type ViewStyle,
} from 'react-native'
import { Gesture, GestureDetector, ScrollView } from 'react-native-gesture-handler'
import Animated, {
  css,
  LayoutAnimationConfig,
  scrollTo,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedStyle,
  useFrameCallback,
  useScrollOffset,
  useSharedValue,
  withSpring,
  withTiming,
  ZoomIn,
  ZoomOut,
  type SharedValue,
} from 'react-native-reanimated'
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller'
import { scheduleOnRN } from 'react-native-worklets'

import { ChannelAvatar } from '@/components/chrome/channel-avatar'
import type { MenuAnchor } from '@/components/chrome/channel-context-menu'
import {
  CHANNEL_GAP,
  CHANNEL_ICON_SIZE,
  CHANNEL_STRIDE,
  SIDEBAR_RAIL_WIDTH,
} from '@/components/chrome/constants'
import { Icon } from '@/components/ui/icon'
import { MorphPressable } from '@/components/ui/morph-pressable'
import { Fonts, PressedOpacity, Radius, Shape, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { usePerformance } from '@/context/performance-context'
import { useBottomInset } from '@/hooks/use-bottom-inset'
import { useChatMeta } from '@/hooks/chat/use-chat'
import { useCountBounce } from '@/hooks/use-count-bounce'
import { useSplitView } from '@/hooks/use-split-view'
import { useTheme } from '@/hooks/use-theme'
import { useUnreadPingsByChannel } from '@/lib/notifications/notification-center'
import type { TwitchChannel } from '@/lib/peepochat/config'
import { findSplit, type ChatSplit } from '@/lib/peepochat/splits'

const PILL_WIDTH = 8
const PILL_ACTIVE_HEIGHT = 36
const UNREAD_DOT = 8
const ROUND = CHANNEL_ICON_SIZE / 2
const SPLIT_AVATAR_SIZE = 22
const SPLIT_AVATAR_RING = 2
const LINK_PADDING = 4
const APART = -1
const SPRING = { damping: 18, stiffness: 260, mass: 0.6 }
const BADGE_IN = ZoomIn.duration(180)
const BADGE_OUT = ZoomOut.duration(140)
const LIST_TOP = Spacing.three - 4
const AUTO_SCROLL_EDGE = 24
const AUTO_SCROLL_RAMP = CHANNEL_STRIDE
const AUTO_SCROLL_SPEED = 900

type Props = {
  onSelectChannel: () => void
  onAddChannel: () => void
  onChannelOptions: (login: string, anchor: MenuAnchor) => void
  onSplitOptions: (splitId: string, anchor: MenuAnchor) => void
}

type RailEntry = {
  key: string
  channels: [TwitchChannel] | [TwitchChannel, TwitchChannel]
  split: ChatSplit | null
}

type Slots = Record<string, number>

type ItemProps = {
  entry: RailEntry
  index: number
  count: number
  active: boolean
  unread: boolean
  mentions: number
  live: boolean
  linked: boolean
  slots: SharedValue<Slots>
  dragKey: SharedValue<string | null>
  scrollOffset: SharedValue<number>
  dragOffset: SharedValue<number>
  dragY: SharedValue<number>
  onSelect: (key: string) => void
  onDrop: (order: string[]) => void
  onDragStart: () => void
  onDragEnd: () => void
  onOptions: (key: string, anchor: MenuAnchor) => void
}

function clamp(value: number, min: number, max: number) {
  'worklet'
  return Math.min(max, Math.max(min, value))
}

function railEntries(
  channels: TwitchChannel[],
  splits: ChatSplit[],
  canSplit: boolean,
): RailEntry[] {
  const entries: RailEntry[] = []
  for (let index = 0; index < channels.length; index++) {
    const channel = channels[index]!
    const split = findSplit(splits, channel.login)
    const partner = channels[index + 1]
    if (canSplit && split && partner && split.channels.includes(partner.login)) {
      entries.push({ key: `split:${split.id}`, channels: [channel, partner], split })
      index++
    } else {
      entries.push({ key: channel.login, channels: [channel], split })
    }
  }
  return entries
}

function slotsFor(entries: RailEntry[]): Slots {
  const slots: Slots = {}
  entries.forEach((entry, index) => {
    slots[entry.key] = index
  })
  return slots
}

function orderFromSlots(slots: Slots): string[] {
  'worklet'
  return Object.keys(slots).sort((a, b) => slots[a]! - slots[b]!)
}

function dragFeedback() {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
}

const RailItem = memo(function RailItem({
  entry,
  index,
  count,
  active,
  unread,
  mentions,
  live,
  linked,
  slots,
  dragKey,
  scrollOffset,
  dragOffset,
  dragY,
  onSelect,
  onDrop,
  onDragStart,
  onDragEnd,
  onOptions,
}: ItemProps) {
  const colors = useTheme()
  const { reduceMotion } = usePerformance()
  const { key, channels } = entry
  const [channel, partner] = channels
  const label = channels.map((item) => item.displayName || item.login).join(' and ')
  const surface = linked ? colors.backgroundSelected : colors.sidebar
  const [tile, setTile] = useState<ViewInstance | null>(null)
  const top = useSharedValue(index * CHANNEL_STRIDE)
  const lifted = useSharedValue(0)
  const pressed = useSharedValue(0)
  const startSlot = useSharedValue(index)
  const translation = useSharedValue(0)
  const scrollStart = useSharedValue(0)
  // Set only when this tile won the drag. dragKey is shared, so a second
  // long press must not take over (or skip) the first tile's cleanup.
  const dragging = useSharedValue(false)

  useAnimatedReaction(
    () => slots.get()[key],
    (slot, previous) => {
      if (slot === undefined || dragKey.get() === key) return
      const target = slot * CHANNEL_STRIDE
      if (previous === null || previous === undefined) top.set(target)
      else if (slot !== previous) top.set(withTiming(target, { duration: 160 }))
    },
  )

  useAnimatedReaction(
    () =>
      dragging.get()
        ? startSlot.get() * CHANNEL_STRIDE +
          translation.get() +
          dragOffset.get() -
          scrollStart.get()
        : null,
    (position) => {
      if (position === null) return
      const y = clamp(position, 0, (count - 1) * CHANNEL_STRIDE)
      top.set(y)
      dragY.set(y)
      const current = slots.get()
      const from = current[key]
      const to = clamp(Math.round(y / CHANNEL_STRIDE), 0, count - 1)
      if (from === undefined || from === to) return
      const next: Slots = {}
      for (const other of Object.keys(current)) {
        const slot = current[other]!
        if (other === key) next[other] = to
        else if (from < to && slot > from && slot <= to) next[other] = slot - 1
        else if (to < from && slot >= to && slot < from) next[other] = slot + 1
        else next[other] = slot
      }
      slots.set(next)
    },
  )

  useEffect(
    () => () => {
      if (dragKey.get() !== key) return
      dragKey.set(null)
      onDragEnd()
    },
    [dragKey, key, onDragEnd],
  )

  const openOptions = useCallback(() => {
    tile?.measureInWindow((x, y, width, height) => onOptions(key, { x, y, width, height }))
  }, [key, onOptions, tile])

  const gesture = useMemo(() => {
    const pan = Gesture.Pan()
      .activateAfterLongPress(260)
      .onStart(() => {
        const owner = dragKey.get()
        if (owner !== null && owner !== key) return
        const slot = slots.get()[key] ?? index
        const offset = scrollOffset.get()
        startSlot.set(slot)
        translation.set(0)
        scrollStart.set(offset)
        dragOffset.set(offset)
        dragY.set(slot * CHANNEL_STRIDE)
        top.set(slot * CHANNEL_STRIDE)
        dragKey.set(key)
        dragging.set(true)
        lifted.set(withSpring(1, SPRING))
        scheduleOnRN(dragFeedback)
        scheduleOnRN(onDragStart)
      })
      .onUpdate((event) => {
        if (dragging.get()) translation.set(event.translationY)
      })
      .onEnd((event) => {
        if (!dragging.get()) return
        const slot = slots.get()[key]
        if (Math.abs(event.translationY) <= 8 && slot === startSlot.get()) scheduleOnRN(openOptions)
      })
      .onFinalize(() => {
        if (!dragging.get()) return
        dragging.set(false)
        const current = slots.get()
        const slot = current[key] ?? startSlot.get()
        top.set(withSpring(slot * CHANNEL_STRIDE, SPRING))
        lifted.set(withSpring(0, SPRING))
        dragKey.set(null)
        if (slot !== startSlot.get()) scheduleOnRN(onDrop, orderFromSlots(current))
        else scheduleOnRN(onDragEnd)
      })

    const tap = Gesture.Tap()
      .maxDuration(260)
      .onBegin(() => {
        pressed.set(withTiming(1, { duration: 90 }))
      })
      .onEnd((_event, success) => {
        if (success) scheduleOnRN(onSelect, key)
      })
      .onFinalize(() => {
        pressed.set(withSpring(0, SPRING))
      })

    return Gesture.Exclusive(pan, tap)
  }, [
    dragKey,
    dragOffset,
    dragY,
    dragging,
    index,
    key,
    lifted,
    onDragEnd,
    onDragStart,
    onDrop,
    onSelect,
    openOptions,
    pressed,
    scrollOffset,
    scrollStart,
    slots,
    startSlot,
    top,
    translation,
  ])

  const itemStyle = useAnimatedStyle(() => ({
    zIndex: dragKey.get() === key ? 10 : 0,
    transform: [
      { translateY: top.get() },
      { scale: 1 + lifted.get() * 0.1 - pressed.get() * 0.06 },
    ],
  }))

  // CSS transitions, not shared values: React owns the resting style, so a
  // re-render can't write an old animated value back and leave a tile
  // looking active.
  const pillHeight = active ? PILL_ACTIVE_HEIGHT : unread ? UNREAD_DOT : 0
  const pillStyle = { height: pillHeight, opacity: pillHeight > 0 ? 1 : 0 }
  const tileStyle = { borderRadius: active ? Radius.lg : ROUND }

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        style={[styles.item, itemStyle]}
        accessible
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        accessibilityLabel={`${label}${partner ? ', split' : ''}${live ? ', live' : ''}${mentions ? `, ${mentions} mentions` : unread ? ', unread' : ''}`}
      >
        <Animated.View
          style={[
            styles.pill,
            reduceMotion ? null : transitions.pill,
            { backgroundColor: colors.sidebarText },
            pillStyle,
          ]}
        />
        <View ref={setTile} collapsable={false}>
          <Animated.View
            style={[
              styles.tile,
              reduceMotion ? null : transitions.tile,
              {
                backgroundColor:
                  partner && active ? colors.backgroundSelected : colors.backgroundElement,
              },
              tileStyle,
            ]}
          >
            {partner ? (
              <>
                <SplitAvatar channel={partner} style={styles.splitSecond} />
                <SplitAvatar channel={channel} style={styles.splitFirst} />
              </>
            ) : (
              <ChannelAvatar
                login={channel.login}
                uri={channel.profileImageUrl}
                size={CHANNEL_ICON_SIZE}
                style={styles.square}
              />
            )}
          </Animated.View>
          {mentions > 0 ? <PingBadge count={mentions} surface={surface} /> : null}
          {live ? (
            <Animated.View
              entering={BADGE_IN}
              exiting={BADGE_OUT}
              style={[styles.live, { backgroundColor: colors.live, borderColor: surface }]}
            >
              <Text style={styles.liveText}>LIVE</Text>
            </Animated.View>
          ) : null}
        </View>
      </Animated.View>
    </GestureDetector>
  )
})

function SplitAvatar({ channel, style }: { channel: TwitchChannel; style: StyleProp<ViewStyle> }) {
  const colors = useTheme()
  return (
    <View style={[styles.splitAvatar, { backgroundColor: colors.sidebar }, style]}>
      <ChannelAvatar login={channel.login} uri={channel.profileImageUrl} size={SPLIT_AVATAR_SIZE} />
    </View>
  )
}

/** Joins a split's two channels when there isn't room to show them side by side. */
function RailLink({
  first,
  second,
  index,
  slots,
}: {
  first: string
  second: string
  index: number
  slots: SharedValue<Slots>
}) {
  const colors = useTheme()
  const top = useSharedValue(index * CHANNEL_STRIDE)
  const shown = useSharedValue(1)

  useAnimatedReaction(
    () => {
      const from = slots.get()[first]
      const to = slots.get()[second]
      if (from === undefined || to === undefined) return null
      return Math.abs(from - to) === 1 ? Math.min(from, to) : APART
    },
    (slot, previous) => {
      if (slot === null || slot === previous) return
      if (slot === APART) {
        shown.set(withTiming(0, { duration: 160 }))
        return
      }
      const target = slot * CHANNEL_STRIDE
      const moving = previous !== null && previous !== undefined && previous !== APART
      top.set(moving ? withTiming(target, { duration: 160 }) : target)
      shown.set(withTiming(1, { duration: 160 }))
    },
  )

  const linkStyle = useAnimatedStyle(() => ({
    opacity: shown.get(),
    transform: [{ translateY: top.get() - LINK_PADDING }],
  }))

  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.link, { backgroundColor: colors.backgroundSelected }, linkStyle]}
    />
  )
}

function PingBadge({ count, surface }: { count: number; surface: string }) {
  const colors = useTheme()
  const bounce = useCountBounce(count)
  return (
    <Animated.View entering={BADGE_IN} exiting={BADGE_OUT} style={styles.ping}>
      <Animated.View
        style={[styles.pingBody, { backgroundColor: colors.ping, borderColor: surface }, bounce]}
      >
        <Text style={styles.pingText}>{count > 9 ? '9+' : count}</Text>
      </Animated.View>
    </Animated.View>
  )
}

function useBottomPadding() {
  const bottomInset = useBottomInset()
  const { height } = useReanimatedKeyboardAnimation()
  const rest = Math.max(bottomInset, Spacing.two)
  return useAnimatedStyle(() => ({
    paddingBottom: Math.max(rest, -height.get()) + Spacing.two,
  }))
}

export function ChannelRail({
  onSelectChannel,
  onAddChannel,
  onChannelOptions,
  onSplitOptions,
}: Props) {
  const colors = useTheme()
  const bottomPadding = useBottomPadding()
  const { config, channels, splits, activeChannelLogin, setActiveChannel, reorderChannels } =
    usePeepochat()
  const { canSplit } = useSplitView()
  const entries = useMemo(
    () => railEntries(channels, splits, canSplit),
    [canSplit, channels, splits],
  )
  const { highlights } = config
  const meta = useChatMeta()
  const unreadPings = useUnreadPingsByChannel()
  const slots = useSharedValue<Slots>(slotsFor(entries))
  const dragKey = useSharedValue<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const scrollRef = useAnimatedRef<RNScrollView>()
  const scrollOffset = useSharedValue(0)
  const dragOffset = useSharedValue(0)
  const dragY = useSharedValue(0)
  const viewportHeight = useSharedValue(0)
  const contentHeight = useSharedValue(0)
  useScrollOffset(scrollRef, scrollOffset)

  useLayoutEffect(() => {
    slots.set(slotsFor(entries))
  }, [entries, slots])

  const autoScroll = useFrameCallback((frame) => {
    if (dragKey.get() === null) return
    const viewport = viewportHeight.get()
    const maxOffset = Math.max(0, contentHeight.get() - viewport)
    const offset = dragOffset.get()
    const tileTop = LIST_TOP + dragY.get() - offset
    const tileBottom = tileTop + CHANNEL_ICON_SIZE
    let direction = 0
    if (tileTop < AUTO_SCROLL_EDGE) {
      direction = -clamp((AUTO_SCROLL_EDGE - tileTop) / AUTO_SCROLL_RAMP, 0, 1)
    } else if (tileBottom > viewport - AUTO_SCROLL_EDGE) {
      direction = clamp((tileBottom - viewport + AUTO_SCROLL_EDGE) / AUTO_SCROLL_RAMP, 0, 1)
    }
    if (direction === 0) return
    const elapsed = Math.min(frame.timeSincePreviousFrame ?? 16, 64) / 1000
    const next = clamp(offset + direction * AUTO_SCROLL_SPEED * elapsed, 0, maxOffset)
    if (next === offset) return
    dragOffset.set(next)
    scrollTo(scrollRef, 0, next, false)
  }, false)

  useEffect(() => {
    autoScroll.setActive(dragging)
  }, [autoScroll, dragging])

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) =>
      scrollOffset.set(event.nativeEvent.contentOffset.y),
    [scrollOffset],
  )
  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => viewportHeight.set(event.nativeEvent.layout.height),
    [viewportHeight],
  )
  const handleContentSize = useCallback(
    (_width: number, height: number) => contentHeight.set(height),
    [contentHeight],
  )

  const handleDragStart = useCallback(() => setDragging(true), [])
  const handleDragEnd = useCallback(() => setDragging(false), [])

  const handleSelect = useCallback(
    (key: string) => {
      const entry = entries.find((item) => item.key === key)
      if (!entry) return
      const [channel, partner] = entry.channels
      setActiveChannel(partner && entry.split ? entry.split.focused : channel.login)
      onSelectChannel()
    },
    [entries, onSelectChannel, setActiveChannel],
  )

  const handleOptions = useCallback(
    (key: string, anchor: MenuAnchor) => {
      const entry = entries.find((item) => item.key === key)
      if (!entry) return
      const [channel, partner] = entry.channels
      if (partner && entry.split) onSplitOptions(entry.split.id, anchor)
      else onChannelOptions(channel.login, anchor)
    },
    [entries, onChannelOptions, onSplitOptions],
  )

  const handleDrop = useCallback(
    (order: string[]) => {
      setDragging(false)
      void Haptics.selectionAsync()
      const byKey = new Map(entries.map((entry) => [entry.key, entry]))
      if (!order.every((key) => byKey.has(key))) return
      reorderChannels(
        order.flatMap((key) => byKey.get(key)?.channels.map((channel) => channel.login) ?? []),
      )
    },
    [entries, reorderChannels],
  )

  return (
    <Animated.View style={[styles.root, { backgroundColor: colors.sidebar }, bottomPadding]}>
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="always"
        showsVerticalScrollIndicator={false}
        scrollEnabled={!dragging}
        scrollEventThrottle={16}
        onScroll={handleScroll}
        onLayout={handleLayout}
        onContentSizeChange={handleContentSize}
      >
        <View style={{ height: Math.max(0, entries.length * CHANNEL_STRIDE - CHANNEL_GAP) }}>
          <LayoutAnimationConfig skipEntering>
            {canSplit
              ? null
              : splits.map((split) => (
                  <RailLink
                    key={split.id}
                    first={split.channels[0]}
                    second={split.channels[1]}
                    index={entries.findIndex((entry) => entry.key === split.channels[0])}
                    slots={slots}
                  />
                ))}
            {entries.map((entry, index) => (
              <RailItem
                key={entry.key}
                entry={entry}
                index={index}
                count={entries.length}
                active={entry.channels.some((channel) => channel.login === activeChannelLogin)}
                unread={entry.channels.some(
                  (channel) =>
                    meta.activity[channel.login]?.unread &&
                    (channel.unreadIndicators ?? highlights.unreadIndicatorsEnabled),
                )}
                mentions={entry.channels.reduce(
                  (total, channel) => total + (unreadPings[channel.login] ?? 0),
                  0,
                )}
                live={
                  highlights.liveIndicatorsEnabled &&
                  entry.channels.some((channel) => meta.live[channel.login])
                }
                linked={!canSplit && entry.split !== null}
                slots={slots}
                dragKey={dragKey}
                scrollOffset={scrollOffset}
                dragOffset={dragOffset}
                dragY={dragY}
                onSelect={handleSelect}
                onDrop={handleDrop}
                onDragStart={handleDragStart}
                onDragEnd={handleDragEnd}
                onOptions={handleOptions}
              />
            ))}
          </LayoutAnimationConfig>
        </View>
      </ScrollView>

      <MorphPressable
        accessibilityRole="button"
        accessibilityLabel="Add channel"
        onPress={onAddChannel}
        radius={Shape.large}
        pressedRadius={Shape.small}
        style={({ pressed }) => [
          styles.addButton,
          {
            backgroundColor: colors.primaryContainer,
            opacity: pressed ? PressedOpacity.filled : 1,
          },
        ]}
      >
        <Icon name="add" size={24} color={colors.onPrimaryContainer} />
      </MorphPressable>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
  },
  scroll: {
    alignSelf: 'stretch',
  },
  list: {
    paddingTop: LIST_TOP,
    paddingBottom: Spacing.three,
  },
  item: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: SIDEBAR_RAIL_WIDTH,
    height: CHANNEL_ICON_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    position: 'absolute',
    left: -PILL_WIDTH / 2,
    width: PILL_WIDTH,
    borderRadius: PILL_WIDTH / 2,
  },
  tile: {
    width: CHANNEL_ICON_SIZE,
    height: CHANNEL_ICON_SIZE,
    overflow: 'hidden',
  },

  splitAvatar: {
    position: 'absolute',
    top: (CHANNEL_ICON_SIZE - SPLIT_AVATAR_SIZE) / 2 - SPLIT_AVATAR_RING,
    padding: SPLIT_AVATAR_RING,
    borderRadius: SPLIT_AVATAR_SIZE / 2 + SPLIT_AVATAR_RING,
  },
  splitFirst: {
    left: 0,
  },
  splitSecond: {
    right: 0,
  },
  link: {
    position: 'absolute',
    top: 0,
    left: (SIDEBAR_RAIL_WIDTH - CHANNEL_ICON_SIZE) / 2 - LINK_PADDING,
    width: CHANNEL_ICON_SIZE + LINK_PADDING * 2,
    height: CHANNEL_STRIDE + CHANNEL_ICON_SIZE + LINK_PADDING * 2,
    borderRadius: ROUND + LINK_PADDING,
  },
  square: {
    borderRadius: 0,
  },
  ping: {
    position: 'absolute',
    top: -4,
    right: -5,
  },
  pingBody: {
    minWidth: 18,
    height: 18,
    paddingHorizontal: 3,
    borderRadius: 9,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pingText: {
    color: '#FFFFFF',
    fontSize: 10,
    lineHeight: 12,
    fontFamily: Fonts.bold,
  },
  live: {
    position: 'absolute',
    bottom: -5,
    alignSelf: 'center',
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 2,
  },
  liveText: {
    color: '#FFFFFF',
    fontSize: 8,
    lineHeight: 10,
    letterSpacing: 0.4,
    fontFamily: Fonts.bold,
  },
  addButton: {
    width: CHANNEL_ICON_SIZE,
    height: CHANNEL_ICON_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.two,
  },
})

const transitions = css.create({
  pill: {
    transitionProperty: ['height', 'opacity'],
    transitionDuration: 180,
    transitionTimingFunction: 'ease-out',
  },
  tile: {
    transitionProperty: 'borderRadius',
    transitionDuration: 200,
    transitionTimingFunction: 'ease-out',
  },
})
