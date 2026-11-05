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
import { Fonts, Radius, Spacing } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'
import { dismissSnackbar, useFrontSnackbarSlot, useSnackbar, type Snackbar } from '@/lib/ui/snackbar'

const ENTER = FadeInDown.duration(200)
const EXIT = FadeOutDown.duration(150)
/** Drag it down this far, or flick it, to send it away. */
const DISMISS_DOWN = 24
/** Sideways, it has to go further, so a slightly sideways tap-drag doesn't lose it. */
const DISMISS_SIDEWAYS = 80
const FLICK = 700
const SETTLE = { damping: 20, stiffness: 300 }

/**
 * Where the current snackbar shows on this screen: `bottom` px above the bottom
 * of the view it's placed in. Each screen puts one just above whatever is
 * docked at its bottom (composer, search bar, floating buttons), inside a view
 * that moves with the keyboard. Only the frontmost slot (the one mounted
 * last) shows it, so it's never drawn twice under a see-through sheet.
 */
export function SnackbarSlot({ bottom }: { bottom: number }) {
  const snackbar = useSnackbar()
  const front = useFrontSnackbarSlot()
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

  // Swipe down or to either side to dismiss.
  const pan = useMemo(
    () =>
      Gesture.Pan()
        .minDistance(8)
        .onUpdate((event) => {
          x.set(event.translationX)
          // Follows the finger down; resists being pulled up.
          y.set(event.translationY > 0 ? event.translationY : event.translationY * 0.2)
        })
        .onEnd((event) => {
          const sideways = Math.abs(event.translationX) > Math.abs(event.translationY)
          if (sideways && (Math.abs(event.translationX) > DISMISS_SIDEWAYS || Math.abs(event.velocityX) > FLICK)) {
            const direction = (event.translationX || event.velocityX) > 0 ? 1 : -1
            x.set(withTiming(direction * width, { duration: 160 }))
            scheduleOnRN(dismissSnackbar, id)
          } else if (!sideways && (event.translationY > DISMISS_DOWN || event.velocityY > FLICK)) {
            y.set(withTiming(120, { duration: 140 }))
            scheduleOnRN(dismissSnackbar, id)
          } else {
            x.set(withSpring(0, SETTLE))
            y.set(withSpring(0, SETTLE))
          }
        }),
    [id, width, x, y]
  )

  const dragStyle = useAnimatedStyle(() => {
    const fade = Math.max(Math.abs(x.get()) / (width * 0.6), Math.max(0, y.get()) / 80)
    return {
      transform: [{ translateX: x.get() }, { translateY: y.get() }],
      opacity: 1 - Math.min(1, fade),
    }
  })

  return (
    <Animated.View entering={ENTER} exiting={EXIT}>
      <GestureDetector gesture={pan}>
        <Animated.View
          accessibilityLiveRegion="polite"
          style={[
            styles.card,
            { backgroundColor: colors.backgroundElement, borderColor: colors.chromeButtonBorder },
            dragStyle,
          ]}>
          {snackbar.icon ? <Icon name={snackbar.icon} size={18} color={colors.textSecondary} /> : null}
          <Text style={[styles.message, { color: colors.text }]} numberOfLines={2}>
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
              style={({ pressed }) => [styles.action, pressed && { backgroundColor: colors.backgroundSelected }]}>
              <Text style={[styles.actionLabel, { color: colors.chatLink }]}>{action.label}</Text>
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
    zIndex: 30,
    elevation: 30,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 2,
    minHeight: 48,
    paddingLeft: Spacing.three,
    paddingRight: Spacing.two,
    paddingVertical: Spacing.one,
    borderRadius: Radius.lg,
    borderWidth: 1,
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
    borderRadius: Radius.md,
  },
  actionLabel: {
    fontSize: 14,
    fontFamily: Fonts.semiBold,
  },
})
