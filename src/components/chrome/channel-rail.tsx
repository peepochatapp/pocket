import * as Haptics from 'expo-haptics'
import { memo, useCallback, useLayoutEffect, useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Gesture, GestureDetector, ScrollView } from 'react-native-gesture-handler'
import Animated, {
  css,
  LayoutAnimationConfig,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  ZoomIn,
  ZoomOut,
  type SharedValue,
} from 'react-native-reanimated'
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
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
import { Fonts, Radius, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { usePerformance } from '@/context/performance-context'
import { useChatMeta } from '@/hooks/chat/use-chat'
import { useCountBounce } from '@/hooks/use-count-bounce'
import { useTheme } from '@/hooks/use-theme'
import { useUnreadPingsByChannel } from '@/lib/notifications/notification-center'
import type { TwitchChannel } from '@/lib/peepochat/config'

// The pill sits half off-screen, so 8 wide shows as a 4px bar / half dot.
const PILL_WIDTH = 8
const PILL_ACTIVE_HEIGHT = 36
const UNREAD_DOT = 8
const ROUND = CHANNEL_ICON_SIZE / 2
const SPRING = { damping: 18, stiffness: 260, mass: 0.6 }
const BADGE_IN = ZoomIn.duration(180)
const BADGE_OUT = ZoomOut.duration(140)

type Props = {
  onSelectChannel: () => void
  onAddChannel: () => void
  /** Long press without dragging; `anchor` is the icon's window position. */
  onChannelOptions: (login: string, anchor: MenuAnchor) => void
}

/** Slot index per channel login. Lives on the UI thread so drags never wait on React. */
type Slots = Record<string, number>

type ItemProps = {
  channel: TwitchChannel
  index: number
  count: number
  active: boolean
  unread: boolean
  mentions: number
  live: boolean
  slots: SharedValue<Slots>
  dragLogin: SharedValue<string | null>
  onSelect: (login: string) => void
  onDrop: (order: string[]) => void
  onDragStart: () => void
  onDragEnd: () => void
  onOptions: (login: string, anchor: MenuAnchor) => void
}

function clamp(value: number, min: number, max: number) {
  'worklet'
  return Math.min(max, Math.max(min, value))
}

function slotsFor(channels: TwitchChannel[]): Slots {
  const slots: Slots = {}
  channels.forEach((channel, index) => {
    slots[channel.login] = index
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
  channel,
  index,
  count,
  active,
  unread,
  mentions,
  live,
  slots,
  dragLogin,
  onSelect,
  onDrop,
  onDragStart,
  onDragEnd,
  onOptions,
}: ItemProps) {
  const colors = useTheme()
  // CSS transitions don't follow Reanimated's reduced motion setting on their own.
  const { reduceMotion } = usePerformance()
  const login = channel.login
  const [tile, setTile] = useState<View | null>(null)
  // Items are absolutely positioned; `top` is this icon's offset in the list.
  const top = useSharedValue(index * CHANNEL_STRIDE)
  const lifted = useSharedValue(0)
  /** Finger down on the icon, before it's a tap or a drag. */
  const pressed = useSharedValue(0)
  const startSlot = useSharedValue(index)
  // Set only when this tile won the drag. dragLogin is shared, so a second
  // long press must not take over (or skip) the first tile's cleanup.
  const dragging = useSharedValue(false)

  // Slide into a new slot when it changes (neighbour dragged past, channel
  // added or removed). The dragged icon follows the finger instead.
  useAnimatedReaction(
    () => slots.get()[login],
    (slot, previous) => {
      if (slot === undefined || dragLogin.get() === login) return
      const target = slot * CHANNEL_STRIDE
      if (previous === null || previous === undefined) top.set(target)
      else if (slot !== previous) top.set(withTiming(target, { duration: 160 }))
    }
  )

  const openOptions = useCallback(() => {
    tile?.measureInWindow((x, y, width, height) => onOptions(login, { x, y, width, height }))
  }, [login, onOptions, tile])

  const gesture = useMemo(() => {
    const pan = Gesture.Pan()
      .activateAfterLongPress(260)
      .onStart(() => {
        const owner = dragLogin.get()
        if (owner !== null && owner !== login) return
        dragging.set(true)
        const slot = slots.get()[login] ?? index
        startSlot.set(slot)
        top.set(slot * CHANNEL_STRIDE)
        dragLogin.set(login)
        lifted.set(withSpring(1, SPRING))
        scheduleOnRN(dragFeedback)
        scheduleOnRN(onDragStart)
      })
      .onUpdate((event) => {
        if (!dragging.get()) return
        const y = clamp(startSlot.get() * CHANNEL_STRIDE + event.translationY, 0, (count - 1) * CHANNEL_STRIDE)
        top.set(y)
        const current = slots.get()
        const from = current[login]
        const to = clamp(Math.round(y / CHANNEL_STRIDE), 0, count - 1)
        if (from === undefined || from === to) return
        const next: Slots = {}
        for (const key of Object.keys(current)) {
          const slot = current[key]!
          if (key === login) next[key] = to
          else if (from < to && slot > from && slot <= to) next[key] = slot - 1
          else if (to < from && slot >= to && slot < from) next[key] = slot + 1
          else next[key] = slot
        }
        slots.set(next)
      })
      .onEnd((event) => {
        if (!dragging.get()) return
        const slot = slots.get()[login]
        if (Math.abs(event.translationY) <= 8 && slot === startSlot.get()) scheduleOnRN(openOptions)
      })
      .onFinalize(() => {
        if (!dragging.get()) return
        dragging.set(false)
        const current = slots.get()
        const slot = current[login] ?? startSlot.get()
        top.set(withSpring(slot * CHANNEL_STRIDE, SPRING))
        lifted.set(withSpring(0, SPRING))
        dragLogin.set(null)
        if (slot !== startSlot.get()) scheduleOnRN(onDrop, orderFromSlots(current))
        else scheduleOnRN(onDragEnd)
      })

    const tap = Gesture.Tap()
      .maxDuration(260)
      .onBegin(() => {
        pressed.set(withTiming(1, { duration: 90 }))
      })
      .onEnd((_event, success) => {
        if (success) scheduleOnRN(onSelect, login)
      })
      .onFinalize(() => {
        pressed.set(withSpring(0, SPRING))
      })

    return Gesture.Exclusive(pan, tap)
  }, [count, dragLogin, dragging, index, lifted, login, onDragEnd, onDragStart, onDrop, onSelect, openOptions, pressed, slots, startSlot, top])

  const itemStyle = useAnimatedStyle(() => ({
    zIndex: dragLogin.get() === login ? 10 : 0,
    transform: [{ translateY: top.get() }, { scale: 1 + lifted.get() * 0.1 - pressed.get() * 0.06 }],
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
        accessibilityLabel={`${channel.displayName || login}${live ? ', live' : ''}${mentions ? `, ${mentions} mentions` : unread ? ', unread' : ''}`}>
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
              { backgroundColor: colors.backgroundElement },
              tileStyle,
            ]}>
            <ChannelAvatar login={login} uri={channel.profileImageUrl} size={CHANNEL_ICON_SIZE} style={styles.square} />
          </Animated.View>
          {mentions > 0 ? <PingBadge count={mentions} /> : null}
          {live ? (
            <Animated.View
              entering={BADGE_IN}
              exiting={BADGE_OUT}
              style={[styles.live, { backgroundColor: colors.live, borderColor: colors.sidebar }]}>
              <Text style={styles.liveText}>LIVE</Text>
            </Animated.View>
          ) : null}
        </View>
      </Animated.View>
    </GestureDetector>
  )
})

/** Mention count on a rail icon. Pops in, and pops again each time it goes up. */
function PingBadge({ count }: { count: number }) {
  const colors = useTheme()
  const bounce = useCountBounce(count)
  return (
    <Animated.View entering={BADGE_IN} exiting={BADGE_OUT} style={styles.ping}>
      <Animated.View style={[styles.pingBody, { backgroundColor: colors.ping, borderColor: colors.sidebar }, bounce]}>
        <Text style={styles.pingText}>{count > 9 ? '9+' : count}</Text>
      </Animated.View>
    </Animated.View>
  )
}

/**
 * Keeps the bottom of the rail above the keyboard, so every channel and the
 * add button stay reachable while typing. The keyboard's height already
 * covers the nav bar.
 */
function useBottomPadding() {
  const insets = useSafeAreaInsets()
  const { height } = useReanimatedKeyboardAnimation()
  const rest = Math.max(insets.bottom, Spacing.two)
  return useAnimatedStyle(() => ({
    paddingBottom: Math.max(rest, -height.get()) + Spacing.two,
  }))
}

export function ChannelRail({ onSelectChannel, onAddChannel, onChannelOptions }: Props) {
  const colors = useTheme()
  const bottomPadding = useBottomPadding()
  const { config, channels, activeChannelLogin, setActiveChannel, reorderChannels } = usePeepochat()
  const { highlights } = config
  const meta = useChatMeta()
  const unreadPings = useUnreadPingsByChannel()
  const slots = useSharedValue<Slots>(slotsFor(channels))
  const dragLogin = useSharedValue<string | null>(null)
  const [dragging, setDragging] = useState(false)

  // Keep slots in step with the saved order. After a drop they already
  // match, so nothing moves.
  useLayoutEffect(() => {
    slots.set(slotsFor(channels))
  }, [channels, slots])

  const handleDragStart = useCallback(() => setDragging(true), [])
  const handleDragEnd = useCallback(() => setDragging(false), [])

  const handleSelect = useCallback(
    (login: string) => {
      setActiveChannel(login)
      onSelectChannel()
    },
    [onSelectChannel, setActiveChannel]
  )

  const handleDrop = useCallback(
    (order: string[]) => {
      setDragging(false)
      void Haptics.selectionAsync()
      reorderChannels(order)
    },
    [reorderChannels]
  )

  return (
    <Animated.View style={[styles.root, { backgroundColor: colors.sidebar }, bottomPadding]}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.list}
        // Switching channels mid-message shouldn't put the keyboard away.
        keyboardShouldPersistTaps="always"
        showsVerticalScrollIndicator={false}
        scrollEnabled={!dragging}>
        <View style={{ height: Math.max(0, channels.length * CHANNEL_STRIDE - CHANNEL_GAP) }}>
          {/* Badges already showing at launch appear without animating. */}
          <LayoutAnimationConfig skipEntering>
            {channels.map((channel, index) => {
              const activity = meta.activity[channel.login]
              return (
                <RailItem
                  key={channel.login}
                  channel={channel}
                  index={index}
                  count={channels.length}
                  active={channel.login === activeChannelLogin}
                  unread={Boolean(activity?.unread) && (channel.unreadIndicators ?? highlights.unreadIndicatorsEnabled)}
                  mentions={unreadPings[channel.login] ?? 0}
                  live={highlights.liveIndicatorsEnabled && Boolean(meta.live[channel.login])}
                  slots={slots}
                  dragLogin={dragLogin}
                  onSelect={handleSelect}
                  onDrop={handleDrop}
                  onDragStart={handleDragStart}
                  onDragEnd={handleDragEnd}
                  onOptions={onChannelOptions}
                />
              )
            })}
          </LayoutAnimationConfig>
        </View>
      </ScrollView>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Add channel"
        onPress={onAddChannel}
        style={({ pressed }) => [
          styles.addButton,
          {
            backgroundColor: pressed ? colors.backgroundSelected : colors.chromeButton,
            borderColor: colors.chromeButtonBorder,
          },
        ]}>
        <Icon name="add" size={24} color={colors.text} />
      </Pressable>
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
    paddingTop: Spacing.three - 4,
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
    borderRadius: CHANNEL_ICON_SIZE / 2,
    borderWidth: 1,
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
