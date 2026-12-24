import * as Haptics from 'expo-haptics'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import { Icon } from '@/components/ui/icon'
import { Fonts, Spacing } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'

const ACTION_DISTANCE = 96
const SPRING = { damping: 22, stiffness: 260, mass: 0.7 }
const PEEK_DISTANCE = 28
export const AVATAR_SIZE = 38

function selectionTick() {
  void Haptics.selectionAsync()
}

function longPressTick() {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
}

function SwipeActions({ unread, offset }: { unread: boolean; offset: SharedValue<number> }) {
  const colors = useTheme()
  const readStyle = useAnimatedStyle(() => ({
    transform: [{ scale: interpolate(-offset.get(), [0, ACTION_DISTANCE], [0.7, 1], 'clamp') }],
  }))
  const deleteStyle = useAnimatedStyle(() => ({
    transform: [{ scale: interpolate(offset.get(), [0, ACTION_DISTANCE], [0.7, 1], 'clamp') }],
  }))
  const readBackground = useAnimatedStyle(() => ({ opacity: offset.get() < 0 ? 1 : 0 }))
  const deleteBackground = useAnimatedStyle(() => ({ opacity: offset.get() > 0 ? 1 : 0 }))

  return (
    <>
      <Animated.View
        style={[
          styles.action,
          styles.readAction,
          { backgroundColor: colors.primary },
          readBackground,
        ]}
      >
        <Animated.View style={[styles.actionContent, readStyle]}>
          <Text style={[styles.actionLabel, { color: colors.primaryForeground }]}>
            {unread ? 'Read' : 'Unread'}
          </Text>
          <Icon name={unread ? 'markRead' : 'undo'} size={22} color={colors.primaryForeground} />
        </Animated.View>
      </Animated.View>
      <Animated.View
        style={[
          styles.action,
          styles.deleteAction,
          { backgroundColor: colors.destructive },
          deleteBackground,
        ]}
      >
        <Animated.View style={[styles.actionContent, deleteStyle]}>
          <Icon name="delete" size={22} color="#FFFFFF" />
          <Text style={[styles.actionLabel, { color: '#FFFFFF' }]}>Delete</Text>
        </Animated.View>
      </Animated.View>
    </>
  )
}

function SelectionCheck({
  selected,
  selectMode,
}: {
  selected: boolean
  selectMode: SharedValue<number>
}) {
  const colors = useTheme()
  const checkStyle = useAnimatedStyle(() => ({
    opacity: selectMode.get(),
    transform: [{ scale: interpolate(selectMode.get(), [0, 1], [0.6, 1]) }],
  }))

  return (
    <Animated.View pointerEvents="none" style={[styles.checkSlot, checkStyle]}>
      <View
        style={[
          styles.checkbox,
          selected
            ? { backgroundColor: colors.primary, borderColor: colors.chatLink }
            : { backgroundColor: colors.backgroundElement, borderColor: colors.inputBorder },
        ]}
      >
        {selected ? <Icon name="check" size={14} color={colors.primaryForeground} /> : null}
      </View>
    </Animated.View>
  )
}

export function SwipeableNotificationRow({
  unread,
  selecting,
  selected,
  peek = false,
  avatar,
  children,
  onPress,
  onLongPress,
  onToggleRead,
  onRemove,
}: {
  unread: boolean
  selecting: boolean
  selected: boolean
  peek?: boolean
  avatar: ReactNode
  children: ReactNode
  onPress: () => void
  onLongPress: () => void
  onToggleRead: () => void
  onRemove: () => void
}) {
  const colors = useTheme()
  const window = useWindowDimensions()
  const [actionsMounted, setActionsMounted] = useState(peek)
  const [checkMounted, setCheckMounted] = useState(selecting)
  if (peek && !actionsMounted) setActionsMounted(true)
  if (selecting && !checkMounted) setCheckMounted(true)
  const width = useSharedValue(window.width)
  const offset = useSharedValue(0)
  const armed = useSharedValue(0)
  const pressed = useSharedValue(0)
  const removing = useSharedValue(false)
  const selectMode = useSharedValue(selecting ? 1 : 0)
  useEffect(() => {
    selectMode.set(
      withTiming(selecting ? 1 : 0, { duration: 180, easing: Easing.out(Easing.quad) }),
    )
  }, [selectMode, selecting])

  useEffect(() => {
    if (!peek) return
    offset.set(
      withDelay(
        600,
        withSequence(
          withTiming(-PEEK_DISTANCE, { duration: 420, easing: Easing.out(Easing.quad) }),
          withTiming(0, { duration: 560, easing: Easing.inOut(Easing.quad) }),
        ),
      ),
    )
  }, [offset, peek])

  const gesture = useMemo(() => {
    const pan = Gesture.Pan()
      .enabled(!selecting)
      .activeOffsetX([-14, 14])
      .failOffsetY([-10, 10])
      .onBegin(() => scheduleOnRN(setActionsMounted, true))
      .onUpdate((event) => {
        const limit = width.get()
        offset.set(Math.max(-limit, Math.min(limit, event.translationX)))
        const next =
          event.translationX >= ACTION_DISTANCE
            ? 1
            : event.translationX <= -ACTION_DISTANCE
              ? -1
              : 0
        if (next !== armed.get()) {
          armed.set(next)
          if (next !== 0) scheduleOnRN(selectionTick)
        }
      })
      .onEnd((event) => {
        const projected = event.translationX + event.velocityX * 0.08
        if (projected >= ACTION_DISTANCE) {
          removing.set(true)
          offset.set(
            withTiming(width.get(), { duration: 180 }, (finished) => {
              if (finished) scheduleOnRN(onRemove)
            }),
          )
          return
        }
        if (projected <= -ACTION_DISTANCE) scheduleOnRN(onToggleRead)
        offset.set(withSpring(0, SPRING))
      })
      .onFinalize(() => {
        armed.set(0)
        if (!removing.get() && offset.get() !== 0) offset.set(withSpring(0, SPRING))
      })

    const longPress = Gesture.LongPress()
      .minDuration(380)
      .onBegin(() => pressed.set(withTiming(1, { duration: 120 })))
      .onStart(() => {
        scheduleOnRN(longPressTick)
        scheduleOnRN(onLongPress)
      })
      .onFinalize(() => pressed.set(withTiming(0, { duration: 160 })))

    const tap = Gesture.Tap()
      .maxDistance(10)
      .onEnd((_event, success) => {
        if (success) scheduleOnRN(onPress)
      })

    return Gesture.Race(pan, Gesture.Exclusive(longPress, tap))
  }, [
    armed,
    offset,
    onLongPress,
    onPress,
    onRemove,
    onToggleRead,
    pressed,
    removing,
    selecting,
    width,
  ])

  const avatarStyle = useAnimatedStyle(() => ({
    opacity: 1 - selectMode.get(),
    transform: [{ scale: interpolate(selectMode.get(), [0, 1], [1, 0.6]) }],
  }))
  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: offset.get() }] }))
  const pressedStyle = useAnimatedStyle(() => ({ opacity: pressed.get() * 0.08 }))

  const readLabel = unread ? 'Mark read' : 'Mark unread'

  return (
    <View
      style={[styles.container, { borderBottomColor: colors.divider }]}
      onLayout={(event) => width.set(event.nativeEvent.layout.width)}
      accessible
      accessibilityRole="button"
      accessibilityState={selecting ? { selected } : undefined}
      accessibilityHint={selecting ? 'Toggles selection' : 'Opens the channel'}
      accessibilityActions={[
        { name: 'activate' },
        { name: 'longpress', label: selecting ? 'Toggle selection' : 'Select' },
        { name: 'toggleRead', label: readLabel },
        { name: 'delete', label: 'Delete' },
      ]}
      onAccessibilityAction={(event) => {
        switch (event.nativeEvent.actionName) {
          case 'activate':
            return onPress()
          case 'longpress':
            return onLongPress()
          case 'toggleRead':
            return onToggleRead()
          case 'delete':
            return onRemove()
        }
      }}
    >
      {actionsMounted ? <SwipeActions unread={unread} offset={offset} /> : null}

      <GestureDetector gesture={gesture}>
        <Animated.View
          style={[
            styles.row,
            { backgroundColor: selected ? colors.backgroundSelected : colors.chatBackground },
            rowStyle,
          ]}
        >
          <Animated.View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { backgroundColor: colors.text }, pressedStyle]}
          />
          <View style={styles.avatarSlot}>
            <Animated.View style={[!unread && !selecting && styles.read, avatarStyle]}>
              {avatar}
            </Animated.View>
            {checkMounted ? <SelectionCheck selected={selected} selectMode={selectMode} /> : null}
          </View>
          <View style={[styles.content, !unread && !selected && styles.read]}>{children}</View>
        </Animated.View>
      </GestureDetector>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  action: {
    ...StyleSheet.absoluteFill,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.four,
  },
  readAction: {
    justifyContent: 'flex-end',
  },
  deleteAction: {
    justifyContent: 'flex-start',
  },
  actionContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  actionLabel: {
    fontSize: 14,
    fontFamily: Fonts.semiBold,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.three - 4,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
  },
  avatarSlot: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
  },
  checkSlot: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },

  content: {
    flex: 1,
    minWidth: 0,
  },
  read: {
    opacity: 0.6,
  },
})
