import { useEffect, useState, type ReactNode } from 'react'
import { Modal, Pressable, StyleSheet, View } from 'react-native'
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'

import { Radius, Spacing } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'

type Props = {
  visible: boolean
  onClose: () => void
  children: ReactNode
  /** Fraction of the screen height the sheet may use. */
  maxHeight?: `${number}%`
  /** Fill maxHeight instead of sizing to content. */
  fill?: boolean
}

const OPEN_MS = 260
const CLOSE_MS = 200

/** Bottom sheet with a dimmed backdrop. Stays mounted until it has animated out. */
export function Sheet({ visible, onClose, children, maxHeight = '70%', fill = false }: Props) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const progress = useSharedValue(0)
  const [closing, setClosing] = useState(false)
  const [wasVisible, setWasVisible] = useState(visible)

  // Track the visible -> hidden edge during render so the modal stays up
  // while the exit animation runs.
  if (wasVisible !== visible) {
    setWasVisible(visible)
    if (!visible) setClosing(true)
  }

  useEffect(() => {
    if (visible) {
      progress.set(withTiming(1, { duration: OPEN_MS, easing: Easing.out(Easing.cubic) }))
    } else {
      progress.set(
        withTiming(0, { duration: CLOSE_MS, easing: Easing.in(Easing.cubic) }, (finished) => {
          if (finished) scheduleOnRN(setClosing, false)
        })
      )
    }
  }, [progress, visible])

  const backdropStyle = useAnimatedStyle(() => ({ opacity: progress.get() }))
  const panelStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: interpolate(progress.get(), [0, 1], [420, 0]) }],
  }))

  if (!visible && !closing) return null

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}>
      <View style={styles.root}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
          />
        </Animated.View>
        <Animated.View
          style={[
            styles.panel,
            {
              backgroundColor: colors.background,
              borderColor: colors.chromeButtonBorder,
              paddingBottom: Math.max(insets.bottom, Spacing.three),
              maxHeight,
              height: fill ? maxHeight : undefined,
            },
            panelStyle,
          ]}>
          <View style={[styles.grabber, { backgroundColor: colors.backgroundSelected }]} />
          {children}
        </Animated.View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  panel: {
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: 0,
    paddingTop: Spacing.two,
  },
  grabber: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    marginBottom: Spacing.two,
  },
})
