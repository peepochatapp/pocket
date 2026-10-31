import {
  cloneElement,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react'
import {
  Modal,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native'
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
  type NativeGesture,
} from 'react-native-gesture-handler'
import Animated, {
  Easing,
  scrollTo,
  useAnimatedRef,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type AnimatedRef,
  type SharedValue,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'

import { Radius, Spacing } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'

type Props = {
  visible: boolean
  onClose: () => void
  children: ReactNode
  /** Fraction of the screen height the sheet may use at rest. */
  maxHeight?: `${number}%`
  /** Fill maxHeight instead of sizing to content. */
  fill?: boolean
  /** Let the sheet be dragged up to full height. Defaults to `fill`. */
  expandable?: boolean
  /** Runs once the sheet has finished animating out. */
  onDismissed?: () => void
  /** Drawn behind the grabber and content, clipped to the sheet's corners. */
  background?: ReactNode
}

const OPEN_MS = 260
const CLOSE_MS = 200
const SPRING = { damping: 26, stiffness: 260, mass: 0.8 }
/** Drag past this share of the sheet's height to dismiss it. */
const DISMISS_FRACTION = 0.3
const DISMISS_VELOCITY = 900

type ScrollBinding = {
  gesture: NativeGesture
  ref: AnimatedRef<any>
  scrollY: SharedValue<number>
  mounted: SharedValue<boolean>
}

const SheetScrollContext = createContext<ScrollBinding | null>(null)

/**
 * Bottom sheet with a dimmed backdrop. Drag down to dismiss; expandable sheets
 * can also be dragged up to full height. Stays mounted until it has animated out.
 *
 * Wrap a scroll view inside it in `SheetScrollable` so drags hand off between
 * the list and the sheet.
 */
export function Sheet({
  visible,
  onClose,
  children,
  maxHeight = '70%',
  fill = false,
  expandable = fill,
  onDismissed,
  background,
}: Props) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const window = useWindowDimensions()
  const [closing, setClosing] = useState(false)
  const [wasVisible, setWasVisible] = useState(visible)
  const onDismissedRef = useRef(onDismissed)
  const onCloseRef = useRef(onClose)
  // Bumped by the drag-to-dismiss gesture; the effect below forwards it to onClose.
  const [closeRequest, setCloseRequest] = useState(0)
  // The close animation also runs on mount; only report a dismissal after a show.
  const shownRef = useRef(false)
  const pendingOpen = useRef(false)

  /** Pixels the panel is pushed down from its resting spot. */
  const offset = useSharedValue(window.height)
  /** Pixels the panel has grown above its resting height. */
  const expansion = useSharedValue(0)
  const panelHeight = useSharedValue(0)
  const rootHeight = useSharedValue(window.height)
  const lastY = useSharedValue(0)
  const lockY = useSharedValue(0)
  const touchInScroll = useSharedValue(false)

  const scrollRef = useAnimatedRef<any>()
  const scrollY = useSharedValue(0)
  const scrollMounted = useSharedValue(false)

  const restFraction = Math.min(1, Math.max(0, parseFloat(maxHeight) / 100))
  const topGap = insets.top + Spacing.two

  useEffect(() => {
    onDismissedRef.current = onDismissed
    onCloseRef.current = onClose
  }, [onClose, onDismissed])

  useEffect(() => {
    if (closeRequest > 0) onCloseRef.current()
  }, [closeRequest])

  const requestClose = useCallback(() => setCloseRequest((count) => count + 1), [])

  // Track the visible -> hidden edge during render so the modal stays up
  // while the exit animation runs.
  if (wasVisible !== visible) {
    setWasVisible(visible)
    if (!visible) setClosing(true)
  }

  useEffect(() => {
    const finishClose = () => {
      setClosing(false)
      expansion.set(0)
      if (shownRef.current) {
        shownRef.current = false
        onDismissedRef.current?.()
      }
    }
    if (visible) {
      shownRef.current = true
      // The open animation starts once the panel has been measured.
      if (panelHeight.get() > 0) {
        offset.set(withTiming(0, { duration: OPEN_MS, easing: Easing.out(Easing.cubic) }))
      } else {
        pendingOpen.current = true
      }
    } else {
      pendingOpen.current = false
      const to = (panelHeight.get() || rootHeight.get()) + 24
      offset.set(
        withTiming(to, { duration: CLOSE_MS, easing: Easing.in(Easing.cubic) }, (finished) => {
          if (finished) scheduleOnRN(finishClose)
        })
      )
    }
  }, [expansion, offset, panelHeight, rootHeight, visible])

  const handlePanelLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const height = event.nativeEvent.layout.height
      panelHeight.set(height)
      if (pendingOpen.current) {
        pendingOpen.current = false
        offset.set(height + 24)
        offset.set(withTiming(0, { duration: OPEN_MS, easing: Easing.out(Easing.cubic) }))
      }
    },
    [offset, panelHeight]
  )

  const handleRootLayout = useCallback(
    (event: LayoutChangeEvent) => rootHeight.set(event.nativeEvent.layout.height),
    [rootHeight]
  )

  const scrollGesture = useMemo(
    () =>
      Gesture.Native()
        .onBegin(() => {
          touchInScroll.set(true)
        })
        .onFinalize(() => {
          touchInScroll.set(false)
        }),
    [touchInScroll]
  )

  const pan = useMemo(() => {
    const maxExpansion = () => {
      'worklet'
      if (!expandable) return 0
      const root = rootHeight.get()
      return Math.max(0, root - topGap - root * restFraction)
    }

    return Gesture.Pan()
      .enabled(visible)
      .activeOffsetY([-8, 8])
      .failOffsetX([-16, 16])
      .simultaneousWithExternalGesture(scrollGesture)
      .onStart(() => {
        lastY.set(0)
        lockY.set(scrollY.get())
      })
      .onUpdate((event) => {
        const delta = event.translationY - lastY.get()
        lastY.set(event.translationY)
        const inScroll = scrollMounted.get() && touchInScroll.get()
        let moved = false

        if (delta < 0) {
          // Finger moving up: undo any pull-down first, then grow the sheet.
          let up = -delta
          const current = offset.get()
          if (current > 0) {
            const take = Math.min(current, up)
            offset.set(current - take)
            up -= take
            moved = true
          }
          const grown = expansion.get()
          const limit = maxExpansion()
          if (up > 0 && grown < limit) {
            expansion.set(Math.min(limit, grown + up))
            moved = true
          }
        } else if (delta > 0 && !(inScroll && scrollY.get() > 0.5)) {
          // Finger moving down with the list at its top: shrink, then pull down.
          let down = delta
          const grown = expansion.get()
          if (grown > 0) {
            const take = Math.min(grown, down)
            expansion.set(grown - take)
            down -= take
          }
          if (down > 0) offset.set(offset.get() + down)
          moved = true
        }

        if (inScroll) {
          // Hold the list still while the sheet itself is moving.
          if (moved) scrollTo(scrollRef, 0, lockY.get(), false)
          else lockY.set(scrollY.get())
        }
      })
      .onEnd((event) => {
        const velocity = event.velocityY
        const pulled = offset.get()
        if (pulled > 0) {
          const height = panelHeight.get()
          const far = pulled > height * DISMISS_FRACTION && velocity > -300
          if (far || velocity > DISMISS_VELOCITY) {
            scheduleOnRN(requestClose)
          } else {
            offset.set(withSpring(0, SPRING))
          }
          return
        }
        const limit = maxExpansion()
        if (limit > 0) {
          const projected = expansion.get() - velocity * 0.15
          expansion.set(withSpring(projected > limit / 2 ? limit : 0, SPRING))
        }
      })
  }, [
    expandable,
    expansion,
    lastY,
    lockY,
    offset,
    panelHeight,
    requestClose,
    restFraction,
    rootHeight,
    scrollGesture,
    scrollMounted,
    scrollRef,
    scrollY,
    topGap,
    touchInScroll,
    visible,
  ])

  const scrollBinding = useMemo<ScrollBinding>(
    () => ({ gesture: scrollGesture, ref: scrollRef, scrollY, mounted: scrollMounted }),
    [scrollGesture, scrollMounted, scrollRef, scrollY]
  )

  const backdropStyle = useAnimatedStyle(() => {
    const height = panelHeight.get()
    if (height <= 0) return { opacity: 0 }
    return { opacity: Math.min(1, Math.max(0, 1 - offset.get() / height)) }
  })

  const panelStyle = useAnimatedStyle(() => {
    const cap = rootHeight.get() * restFraction + expansion.get()
    return fill
      ? { height: cap, maxHeight: cap, transform: [{ translateY: offset.get() }] }
      : { maxHeight: cap, transform: [{ translateY: offset.get() }] }
  })

  if (!visible && !closing) return null

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}>
      <GestureHandlerRootView style={styles.root} onLayout={handleRootLayout}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
          />
        </Animated.View>
        <GestureDetector gesture={pan}>
          <Animated.View
            onLayout={handlePanelLayout}
            style={[
              styles.panel,
              {
                backgroundColor: colors.background,
                borderColor: colors.chromeButtonBorder,
                paddingBottom: Math.max(insets.bottom, Spacing.three),
              },
              panelStyle,
            ]}>
            {background ? (
              <View style={styles.background} pointerEvents="none">
                {background}
              </View>
            ) : null}
            <View style={[styles.grabber, { backgroundColor: colors.backgroundSelected }]} />
            <SheetScrollContext.Provider value={scrollBinding}>{children}</SheetScrollContext.Provider>
          </Animated.View>
        </GestureDetector>
      </GestureHandlerRootView>
    </Modal>
  )
}

type ScrollableProps = {
  onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void
}

/**
 * Wraps the scroll view (ScrollView, FlatList, SectionList) inside a Sheet so
 * dragging hands off between the list and the sheet. Only one may be mounted
 * per sheet at a time.
 */
export function SheetScrollable({ children }: { children: ReactElement<ScrollableProps> }) {
  const binding = useContext(SheetScrollContext)

  useEffect(() => {
    if (!binding) return
    binding.mounted.set(true)
    binding.scrollY.set(0)
    return () => {
      binding.mounted.set(false)
      binding.scrollY.set(0)
    }
  }, [binding])

  if (!binding) return children

  const childOnScroll = children.props.onScroll
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    binding.scrollY.set(event.nativeEvent.contentOffset.y)
    childOnScroll?.(event)
  }

  return (
    <GestureDetector gesture={binding.gesture}>
      {cloneElement(children as ReactElement<Record<string, unknown>>, {
        ref: binding.ref,
        onScroll,
        scrollEventThrottle: 16,
        bounces: false,
        overScrollMode: 'never',
      })}
    </GestureDetector>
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
    overflow: 'hidden',
  },
  background: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  grabber: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    marginBottom: Spacing.two,
  },
})
