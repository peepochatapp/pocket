import { useMemo } from 'react'
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  FadeInDown,
  FadeOutDown,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import { Icon } from '@/components/ui/icon'
import { Fonts, Motion, Shape, Spacing } from '@/constants/theme'
import { SHEET_MAX_WIDTH } from '@/hooks/use-adaptive-layout'
import { useTheme } from '@/hooks/use-theme'
import {
  dismissSnackbar,
  useFrontSnackbarSlot,
  useSnackbar,
  type Snackbar,
} from '@/lib/ui/snackbar'

const ENTER = FadeInDown.springify()
  .damping(Motion.spatial.damping)
  .stiffness(Motion.spatial.stiffness)
  .mass(Motion.spatial.mass)
const EXIT = FadeOutDown.duration(150)
const DISMISS_DOWN = 24
const DISMISS_SIDEWAYS = 80
const FLICK = 700

export function SnackbarSlot({ bottom, behind = false }: { bottom: number; behind?: boolean }) {
  const snackbar = useSnackbar()
  const front = useFrontSnackbarSlot(behind)
  if (!snackbar || !front) return null
  return (
    <View pointerEvents="box-none" style={[styles.slot, { bottom }]}>
      <SnackbarCard key={snackbar.id} snackbar={snackbar} />
    </View>
  )
}

function SnackbarCard({ snackbar }: { snackbar: Snackbar }) {
  const colors = useTheme()
  const { width } = useWindowDimensions()
  const x = useSharedValue(0)
  const y = useSharedValue(0)
  const { id, action } = snackbar

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .minDistance(8)
        .onUpdate((event) => {
          x.set(event.translationX)
          y.set(event.translationY > 0 ? event.translationY : event.translationY * 0.2)
        })
        .onEnd((event) => {
          const sideways = Math.abs(event.translationX) > Math.abs(event.translationY)
          if (
            sideways &&
            (Math.abs(event.translationX) > DISMISS_SIDEWAYS || Math.abs(event.velocityX) > FLICK)
          ) {
            const direction = (event.translationX || event.velocityX) > 0 ? 1 : -1
            x.set(withTiming(direction * width, { duration: 160 }))
            scheduleOnRN(dismissSnackbar, id)
          } else if (!sideways && (event.translationY > DISMISS_DOWN || event.velocityY > FLICK)) {
            y.set(withTiming(120, { duration: 140 }))
            scheduleOnRN(dismissSnackbar, id)
          } else {
            x.set(withSpring(0, Motion.spatial))
            y.set(withSpring(0, Motion.spatial))
          }
        }),
    [id, width, x, y],
  )

  const dragStyle = useAnimatedStyle(() => {
    const fade = Math.max(Math.abs(x.get()) / (width * 0.6), Math.max(0, y.get()) / 80)
    return {
      transform: [{ translateX: x.get() }, { translateY: y.get() }],
      opacity: 1 - Math.min(1, fade),
    }
  })

  return (
    <Animated.View entering={ENTER} exiting={EXIT} style={styles.cardSlot}>
      <GestureDetector gesture={pan}>
        <Animated.View
          accessibilityLiveRegion="polite"
          style={[styles.card, { backgroundColor: colors.inverseSurface }, dragStyle]}
        >
          {snackbar.icon ? (
            <Icon name={snackbar.icon} size={18} color={colors.inverseOnSurface} />
          ) : null}
          <Text style={[styles.message, { color: colors.inverseOnSurface }]} numberOfLines={2}>
            {snackbar.message}
          </Text>
          {action ? (
            <Pressable
              onPress={() => {
                dismissSnackbar(id)
                action.onPress()
              }}
              hitSlop={8}
              accessibilityRole="button"
              style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
            >
              <Text style={[styles.actionLabel, { color: colors.inversePrimary }]}>
                {action.label}
              </Text>
            </Pressable>
          ) : null}
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  slot: {
    position: 'absolute',
    left: Spacing.three - 4,
    right: Spacing.three - 4,
    alignItems: 'center',
    zIndex: 30,
    elevation: 30,
  },
  cardSlot: {
    width: '100%',
    maxWidth: SHEET_MAX_WIDTH,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 2,
    minHeight: 48,
    paddingLeft: Spacing.three,
    paddingRight: Spacing.two,
    paddingVertical: Spacing.one,
    borderRadius: Shape.medium,
    boxShadow: '0 4px 14px rgba(0,0,0,0.3)',
  },
  message: {
    flex: 1,
    paddingVertical: Spacing.two,
    fontSize: 14,
    lineHeight: 19,
    fontFamily: Fonts.medium,
  },
  action: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: Spacing.three - 4,
    borderRadius: Shape.full,
  },
  actionPressed: {
    backgroundColor: 'rgba(128, 128, 128, 0.2)',
  },
  actionLabel: {
    fontSize: 14,
    fontFamily: Fonts.semiBold,
  },
})
