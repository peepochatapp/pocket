import * as Haptics from 'expo-haptics'
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Gesture, GestureDetector, ScrollView } from 'react-native-gesture-handler'
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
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
import { useChatMeta } from '@/hooks/chat/use-chat'
import { useTheme } from '@/hooks/use-theme'
import type { TwitchChannel } from '@/lib/peepochat/config'

// The pill sits half off-screen, so 8 wide shows as a 4px bar / half dot.
const PILL_WIDTH = 8
const PILL_ACTIVE_HEIGHT = 36
const UNREAD_DOT = 8
const ROUND = CHANNEL_ICON_SIZE / 2
const SPRING = { damping: 18, stiffness: 260, mass: 0.6 }

type Props = {
  onSelectChannel: () => void
  onAddChannel: () => void
  /** Long press without dragging; `anchor` is the icon's window position. */
  onChannelOptions: (login: string, anchor: MenuAnchor) => void
}

type ItemProps = {
  channel: TwitchChannel
  index: number
  count: number
  active: boolean
  unread: boolean
  mentions: number
  live: boolean
  dragIndex: SharedValue<number>
  dragY: SharedValue<number>
  onSelect: (login: string) => void
  onDrop: (from: number, to: number) => void
  onDragStart: () => void
  onDragCancel: () => void
  onOptions: (login: string, anchor: MenuAnchor) => void
}

function clamp(value: number, min: number, max: number) {
  'worklet'
  return Math.min(max, Math.max(min, value))
}

function dragFeedback() {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
}

function RailItem({
  channel,
  index,
  count,
  active,
  unread,
  mentions,
  live,
  dragIndex,
  dragY,
  onSelect,
  onDrop,
  onDragStart,
  onDragCancel,
  onOptions,
}: ItemProps) {
  const colors = useTheme()
  const login = channel.login
  const [tile, setTile] = useState<View | null>(null)

  const openOptions = useCallback(() => {
    tile?.measureInWindow((x, y, width, height) => onOptions(login, { x, y, width, height }))
  }, [login, onOptions, tile])

  const gesture = useMemo(() => {
    const pan = Gesture.Pan()
      .activateAfterLongPress(260)
      .onStart(() => {
        dragIndex.set(index)
        dragY.set(0)
        scheduleOnRN(dragFeedback)
        scheduleOnRN(onDragStart)
      })
      .onUpdate((event) => {
        dragY.set(event.translationY)
      })
      .onEnd((event) => {
        const moved = Math.abs(event.translationY) > 8
        const to = clamp(index + Math.round(event.translationY / CHANNEL_STRIDE), 0, count - 1)
        if (moved && to !== index) {
          scheduleOnRN(onDrop, index, to)
          return
        }
        dragIndex.set(-1)
        dragY.set(0)
        scheduleOnRN(onDragCancel)
        if (!moved) scheduleOnRN(openOptions)
      })
      .onFinalize((_event, success) => {
        if (!success && dragIndex.get() === index) {
          dragIndex.set(-1)
          dragY.set(0)
          scheduleOnRN(onDragCancel)
        }
      })

    const tap = Gesture.Tap()
      .maxDuration(260)
      .onEnd((_event, success) => {
        if (success) scheduleOnRN(onSelect, login)
      })

    return Gesture.Exclusive(pan, tap)
  }, [count, dragIndex, dragY, index, login, onDragCancel, onDragStart, onDrop, onSelect, openOptions])

  const itemStyle = useAnimatedStyle(() => {
    const from = dragIndex.get()
    if (from === -1) {
      return { zIndex: 0, transform: [{ translateY: 0 }, { scale: 1 }] }
    }
    if (from === index) {
      return {
        zIndex: 10,
        transform: [{ translateY: dragY.get() }, { scale: withSpring(1.1, SPRING) }],
      }
    }
    const to = clamp(from + Math.round(dragY.get() / CHANNEL_STRIDE), 0, count - 1)
    let shift = 0
    if (from < index && index <= to) shift = -CHANNEL_STRIDE
    else if (to <= index && index < from) shift = CHANNEL_STRIDE
    return {
      zIndex: 0,
      transform: [{ translateY: withTiming(shift, { duration: 160 }) }, { scale: 1 }],
    }
  })

  // Animate shared values from effects rather than inside the style
  // updaters: updaters rebuilt on every re-render (each chat message) could
  // leave a tile stuck looking active.
  const showDot = unread && !active
  const pillTarget = active ? PILL_ACTIVE_HEIGHT : showDot ? UNREAD_DOT : 0
  const pillHeight = useSharedValue(pillTarget)
  const pillOpacity = useSharedValue(pillTarget > 0 ? 1 : 0)
  const radius = useSharedValue(active ? Radius.lg : ROUND)

  useEffect(() => {
    pillHeight.set(withSpring(pillTarget, SPRING))
    pillOpacity.set(withTiming(pillTarget > 0 ? 1 : 0, { duration: 150 }))
  }, [pillHeight, pillOpacity, pillTarget])

  useEffect(() => {
    radius.set(withTiming(active ? Radius.lg : ROUND, { duration: 200 }))
  }, [active, radius])

  const pillStyle = useAnimatedStyle(() => ({
    height: Math.max(0, pillHeight.get()),
    opacity: pillOpacity.get(),
  }))

  const tileStyle = useAnimatedStyle(() => ({ borderRadius: radius.get() }))

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        style={[styles.item, itemStyle]}
        accessible
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        accessibilityLabel={`${channel.displayName || login}${live ? ', live' : ''}${mentions ? `, ${mentions} mentions` : unread ? ', unread' : ''}`}>
        <Animated.View style={[styles.pill, { backgroundColor: colors.sidebarText }, pillStyle]} />
        <View ref={setTile} collapsable={false}>
          <Animated.View style={[styles.tile, { backgroundColor: colors.backgroundElement }, tileStyle]}>
            <ChannelAvatar login={login} uri={channel.profileImageUrl} size={CHANNEL_ICON_SIZE} style={styles.square} />
          </Animated.View>
          {mentions > 0 ? (
            <View style={[styles.ping, { backgroundColor: colors.ping, borderColor: colors.sidebar }]}>
              <Text style={styles.pingText}>{mentions > 9 ? '9+' : mentions}</Text>
            </View>
          ) : null}
          {live ? (
            <View style={[styles.live, { backgroundColor: colors.live, borderColor: colors.sidebar }]}>
              <Text style={styles.liveText}>LIVE</Text>
            </View>
          ) : null}
        </View>
      </Animated.View>
    </GestureDetector>
  )
}

export function ChannelRail({ onSelectChannel, onAddChannel, onChannelOptions }: Props) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const { config, channels, activeChannelLogin, setActiveChannel, reorderChannels } = usePeepochat()
  const { highlights } = config
  const meta = useChatMeta()
  const dragIndex = useSharedValue(-1)
  const dragY = useSharedValue(0)
  const [dragging, setDragging] = useState(false)
  const [orderedChannels, setOrderedChannels] = useState(channels)

  // Clear drag state in the same commit that applies the new order, so the
  // dropped icon doesn't flash back to its old slot.
  if (orderedChannels !== channels) {
    setOrderedChannels(channels)
    setDragging(false)
  }
  useLayoutEffect(() => {
    dragIndex.set(-1)
    dragY.set(0)
  }, [channels, dragIndex, dragY])

  const handleDragStart = useCallback(() => setDragging(true), [])
  const handleDragCancel = useCallback(() => setDragging(false), [])

  const handleSelect = useCallback(
    (login: string) => {
      setActiveChannel(login)
      onSelectChannel()
    },
    [onSelectChannel, setActiveChannel]
  )

  const handleDrop = useCallback(
    (from: number, to: number) => {
      const order = channels.map((channel) => channel.login)
      const [moved] = order.splice(from, 1)
      if (!moved) return
      order.splice(to, 0, moved)
      void Haptics.selectionAsync()
      reorderChannels(order)
    },
    [channels, reorderChannels]
  )

  return (
    <View style={[styles.root, { backgroundColor: colors.sidebar, paddingBottom: Math.max(insets.bottom, Spacing.two) + Spacing.two }]}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        scrollEnabled={!dragging}>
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
              mentions={activity?.mentions ?? 0}
              live={highlights.liveIndicatorsEnabled && Boolean(meta.live[channel.login])}
              dragIndex={dragIndex}
              dragY={dragY}
              onSelect={handleSelect}
              onDrop={handleDrop}
              onDragStart={handleDragStart}
              onDragCancel={handleDragCancel}
              onOptions={onChannelOptions}
            />
          )
        })}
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
    </View>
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
    gap: CHANNEL_GAP,
  },
  item: {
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
