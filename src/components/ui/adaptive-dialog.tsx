import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Keyboard, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller'
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'

import { Motion, Shape, Spacing } from '@/constants/theme'
import { isFloatingLayout } from '@/hooks/use-adaptive-layout'
import { useTheme } from '@/hooks/use-theme'

const CLOSE = { duration: 180, easing: Easing.in(Easing.cubic) }
const DIALOG_MAX_WIDTH = 640
const DIALOG_MAX_HEIGHT = 760
const DIALOG_MARGIN = Spacing.four
const FLOATING_SCALE = 0.04

type Props = {
  visible: boolean
  onClose: () => void
  closeLabel: string
  onDismissed?: () => void
  children: ReactNode
}

export function AdaptiveDialog(props: Props) {
  const { visible } = props
  const [closing, setClosing] = useState(false)
  const [wasVisible, setWasVisible] = useState(visible)

  if (wasVisible !== visible) {
    setWasVisible(visible)
    setClosing(!visible)
  }

  if (!visible && !closing) return null
  return <AdaptiveDialogContent {...props} setClosing={setClosing} />
}

function AdaptiveDialogContent({
  visible,
  onClose,
  closeLabel,
  onDismissed,
  children,
  setClosing,
}: Props & { setClosing: (closing: boolean) => void }) {
  const colors = useTheme()
  const window = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const floating = isFloatingLayout(window.width, window.height)
  const keyboard = useReanimatedKeyboardAnimation()
  const progress = useSharedValue(0)
  const visibleRef = useRef(visible)
  const onDismissedRef = useRef(onDismissed)

  useEffect(() => {
    visibleRef.current = visible
    onDismissedRef.current = onDismissed
  }, [onDismissed, visible])

  const finishClose = useCallback(() => {
    if (visibleRef.current) return
    setClosing(false)
    onDismissedRef.current?.()
  }, [setClosing])

  useEffect(() => {
    if (visible) {
      progress.set(withSpring(1, Motion.spatial))
      return
    }
    Keyboard.dismiss()
    progress.set(
      withTiming(0, CLOSE, (finished) => {
        if (finished) scheduleOnRN(finishClose)
      }),
    )
  }, [finishClose, progress, visible])

  const width = window.width
  const frameStyle = useAnimatedStyle(() => {
    const inset = floating ? 1 : 0
    return {
      paddingTop: (insets.top + DIALOG_MARGIN) * inset,
      paddingLeft: (insets.left + DIALOG_MARGIN) * inset,
      paddingRight: (insets.right + DIALOG_MARGIN) * inset,
      paddingBottom: (Math.max(-keyboard.height.get(), insets.bottom) + DIALOG_MARGIN) * inset,
    }
  })
  const backdropStyle = useAnimatedStyle(() => ({
    opacity: floating ? Math.min(1, progress.get()) : 0,
  }))
  const panelStyle = useAnimatedStyle(() => {
    const shown = progress.get()
    const clamped = Math.min(1, shown)
    if (floating) {
      return {
        opacity: clamped,
        transform: [{ translateX: 0 }, { scale: 1 - (1 - shown) * FLOATING_SCALE }],
      }
    }
    return { opacity: 1, transform: [{ translateX: (1 - clamped) * width }, { scale: 1 }] }
  })

  const panelHeight = Math.min(
    window.height - insets.top - insets.bottom - DIALOG_MARGIN * 2,
    DIALOG_MAX_HEIGHT,
  )

  return (
    <View style={styles.overlay} pointerEvents={visible ? 'box-none' : 'none'}>
      {floating ? (
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: colors.sheetBackdrop },
            backdropStyle,
          ]}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={closeLabel}
          />
        </Animated.View>
      ) : null}
      <Animated.View style={[styles.frame, frameStyle]} pointerEvents="box-none">
        <View style={styles.center} pointerEvents="box-none">
          <Animated.View
            accessibilityViewIsModal
            style={[
              styles.panel,
              { backgroundColor: colors.chatBackground },
              floating ? [styles.floatingPanel, { height: panelHeight }] : styles.fullPanel,
              panelStyle,
            ]}
          >
            {children}
          </Animated.View>
        </View>
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 10,
    elevation: 10,
  },
  frame: {
    ...StyleSheet.absoluteFill,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  panel: {
    overflow: 'hidden',
  },
  fullPanel: {
    width: '100%',
    height: '100%',
  },
  floatingPanel: {
    width: '100%',
    maxWidth: DIALOG_MAX_WIDTH,
    maxHeight: '100%',
    borderRadius: Shape.extraLarge,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
    elevation: 16,
  },
})
