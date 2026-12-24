import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Keyboard, Pressable, StyleSheet } from 'react-native'
import Animated, {
  Easing,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import { useSidePanelWidth, useWideLayout } from '@/hooks/use-adaptive-layout'
import { useTheme } from '@/hooks/use-theme'

const OPEN = { duration: 260, easing: Easing.out(Easing.cubic) }
const CLOSE = { duration: 200, easing: Easing.in(Easing.cubic) }

const SettledContext = createContext(false)

export function useSidePanelSettled() {
  return useContext(SettledContext)
}

type Props = {
  visible: boolean
  onClose: () => void
  closeLabel: string
  drag?: SharedValue<number>
  animateIn?: boolean
  onDismissed?: () => void
  children: ReactNode
}

export function SidePanel(props: Props) {
  const { visible } = props
  const [closing, setClosing] = useState(false)
  const [wasVisible, setWasVisible] = useState(visible)

  if (wasVisible !== visible) {
    setWasVisible(visible)
    setClosing(!visible)
  }

  if (!visible && !closing) return null
  return <SidePanelContent {...props} setClosing={setClosing} />
}

function SidePanelContent({
  visible,
  onClose,
  closeLabel,
  drag,
  animateIn = true,
  onDismissed,
  children,
  setClosing,
}: Props & { setClosing: (closing: boolean) => void }) {
  const colors = useTheme()
  const wide = useWideLayout()
  const width = useSidePanelWidth()
  const progress = useSharedValue(animateIn ? 0 : 1)
  const fallbackDrag = useSharedValue(1)
  const shown = drag ?? fallbackDrag
  const [settled, setSettled] = useState(false)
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
      progress.set(animateIn ? withTiming(1, OPEN) : 1)
      return
    }
    Keyboard.dismiss()
    progress.set(
      withTiming(0, CLOSE, (finished) => {
        if (finished) scheduleOnRN(finishClose)
      }),
    )
  }, [animateIn, finishClose, progress, visible])

  useAnimatedReaction(
    () => progress.get() * shown.get() >= 1,
    (open, previous) => {
      if (open && !previous) scheduleOnRN(setSettled, true)
    },
  )

  const panelStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (1 - progress.get() * shown.get()) * width }],
  }))
  const backdropStyle = useAnimatedStyle(() => ({ opacity: progress.get() * shown.get() }))

  return (
    <Animated.View style={styles.overlay} pointerEvents={visible ? 'box-none' : 'none'}>
      {wide ? (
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
      <Animated.View
        style={[
          styles.panel,
          { width, backgroundColor: colors.chatBackground },
          wide && [styles.widePanel, { borderLeftColor: colors.divider }],
          panelStyle,
        ]}
      >
        <SettledContext.Provider value={settled}>{children}</SettledContext.Provider>
      </Animated.View>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 10,
    elevation: 10,
  },
  panel: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
  },
  widePanel: {
    borderLeftWidth: 1,
  },
})
