import { Image } from 'expo-image'
import { SymbolView } from 'expo-symbols'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import {
  CHANNEL_ICON_SIZE,
  SIDEBAR_RAIL_WIDTH,
} from '@/components/chrome/constants'
import { Radius, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useTheme } from '@/hooks/use-theme'
import type { TwitchChannel } from '@/lib/peepochat/config'

const FALLBACK_AVATAR =
  'https://static-cdn.jtvnw.net/user-default-pictures-uv/294c98b6-e7ac-11e9-8b5c-784f43822e80-profile_image-70x70.png'

const CHANNEL_GAP = Spacing.three
const ROW_STRIDE = CHANNEL_ICON_SIZE + CHANNEL_GAP
const ACTIVE_PILL_HEIGHT = 36
const ACTIVE_PILL_WIDTH = 4

type Props = {
  onSelectChannel: () => void
  onAddChannel: () => void
}

type RailItemProps = {
  channel: TwitchChannel
  index: number
  active: boolean
  isDragging: boolean
  dimmed: boolean
  onSelect: (login: string) => void
  onDragStart: (login: string) => void
  onDragEnd: (login: string, translationY: number) => void
}

function ChannelRailItem({
  channel,
  index,
  active,
  isDragging,
  dimmed,
  onSelect,
  onDragStart,
  onDragEnd,
}: RailItemProps) {
  const colors = useTheme()
  const translateY = useSharedValue(0)
  const scale = useSharedValue(1)

  useEffect(() => {
    if (!isDragging) {
      translateY.value = withSpring(0)
      scale.value = withSpring(1)
    }
  }, [isDragging, scale, translateY])

  const gesture = useMemo(() => {
    const pan = Gesture.Pan()
      .activateAfterLongPress(220)
      .onStart(() => {
        scale.value = withSpring(1.08)
        runOnJS(onDragStart)(channel.login)
      })
      .onUpdate((event) => {
        translateY.value = event.translationY
      })
      .onFinalize((event) => {
        const moved =
          Math.abs(event.translationY) > 6 || Math.abs(event.translationX) > 6
        translateY.value = withSpring(0)
        scale.value = withSpring(1)
        runOnJS(onDragEnd)(channel.login, moved ? event.translationY : 0)
      })

    const tap = Gesture.Tap().onEnd(() => {
      runOnJS(onSelect)(channel.login)
    })

    return Gesture.Exclusive(pan, tap)
  }, [channel.login, onDragEnd, onDragStart, onSelect, scale, translateY])

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }, { scale: scale.value }],
    zIndex: isDragging ? 10 : index,
  }))

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={[styles.itemWrap, animatedStyle]}>
        {active ? (
          <View style={[styles.activePill, { backgroundColor: colors.text }]} />
        ) : null}
        <Image
          source={{ uri: channel.profileImageUrl || FALLBACK_AVATAR }}
          style={[
            styles.avatar,
            {
              borderRadius: active ? Radius.lg : CHANNEL_ICON_SIZE / 2,
              opacity: dimmed ? 0.55 : 1,
            },
          ]}
          contentFit="cover"
        />
      </Animated.View>
    </GestureDetector>
  )
}

export function ChannelRail({ onSelectChannel, onAddChannel }: Props) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const {
    channels,
    activeChannelLogin,
    setActiveChannel,
    reorderChannels,
  } = usePeepochat()

  const [draggingLogin, setDraggingLogin] = useState<string | null>(null)

  const handleSelect = useCallback(
    (login: string) => {
      setActiveChannel(login)
      onSelectChannel()
    },
    [onSelectChannel, setActiveChannel]
  )

  const handleDragStart = useCallback((login: string) => {
    setDraggingLogin(login)
  }, [])

  const handleDragEnd = useCallback(
    (login: string, translationY: number) => {
      setDraggingLogin(null)
      if (translationY === 0) return

      const fromIndex = channels.findIndex((channel) => channel.login === login)
      if (fromIndex < 0) return

      const targetIndex = Math.max(
        0,
        Math.min(
          channels.length - 1,
          fromIndex + Math.round(translationY / ROW_STRIDE)
        )
      )
      if (targetIndex === fromIndex) return

      const next = channels.map((channel) => channel.login)
      const [moved] = next.splice(fromIndex, 1)
      if (!moved) return
      next.splice(targetIndex, 0, moved)
      reorderChannels(next)
    },
    [channels, reorderChannels]
  )

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: colors.sidebar,
          width: SIDEBAR_RAIL_WIDTH,
          paddingBottom: Math.max(insets.bottom, Spacing.two),
        },
      ]}>
      <View style={styles.list}>
        {channels.map((channel, index) => (
          <ChannelRailItem
            key={channel.login}
            channel={channel}
            index={index}
            active={channel.login === activeChannelLogin}
            isDragging={draggingLogin === channel.login}
            dimmed={Boolean(draggingLogin) && draggingLogin !== channel.login}
            onSelect={handleSelect}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
          />
        ))}
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Add channel"
        onPress={onAddChannel}
        style={({ pressed }) => [
          styles.addButton,
          {
            backgroundColor: colors.primary,
            opacity: pressed ? 0.85 : 1,
          },
        ]}>
        <SymbolView
          name={{ ios: 'plus', android: 'add', web: 'add' }}
          size={22}
          weight="bold"
          tintColor={colors.primaryForeground}
        />
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    paddingTop: Spacing.two,
  },
  list: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    gap: CHANNEL_GAP,
  },
  itemWrap: {
    width: SIDEBAR_RAIL_WIDTH,
    height: CHANNEL_ICON_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activePill: {
    position: 'absolute',
    left: 0,
    width: ACTIVE_PILL_WIDTH,
    height: ACTIVE_PILL_HEIGHT,
    borderTopRightRadius: ACTIVE_PILL_WIDTH,
    borderBottomRightRadius: ACTIVE_PILL_WIDTH,
  },
  avatar: {
    width: CHANNEL_ICON_SIZE,
    height: CHANNEL_ICON_SIZE,
  },
  addButton: {
    width: CHANNEL_ICON_SIZE,
    height: CHANNEL_ICON_SIZE,
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: CHANNEL_GAP,
  },
})
