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
  Keyboard,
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
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller'
import Animated, {
  Easing,
  measure,
  scrollTo,
  useAnimatedRef,
  useAnimatedStyle,
  useScrollOffset,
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
  /** Runs once the sheet has finished animating in. */
  onOpened?: () => void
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
/** A fast flick only dismisses once the sheet has visibly moved this far. */
const FLICK_MIN_PULL = 48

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
  onOpened,
  onDismissed,
  background,
}: Props) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const window = useWindowDimensions()
  const keyboard = useReanimatedKeyboardAnimation()
  const [closing, setClosing] = useState(false)
  const [wasVisible, setWasVisible] = useState(visible)
  const onOpenedRef = useRef(onOpened)
  const onDismissedRef = useRef(onDismissed)
  const onCloseRef = useRef(onClose)
  const visibleRef = useRef(visible)
  // The close animation also runs on mount; only report a dismissal after a show.
  const shownRef = useRef(false)
  const pendingOpen = useRef<(() => void) | null>(null)

  /** Pixels the panel is pushed down from its resting spot. */
  const offset = useSharedValue(window.height)
  /** Pixels the panel has grown above its resting height. */
  const expansion = useSharedValue(0)
  const panelHeight = useSharedValue(0)
  const rootHeight = useSharedValue(window.height)
  const lastY = useSharedValue(0)
  const lockY = useSharedValue(0)
  /** The current drag is scrolling the list, so the sheet stays put until release. */
  const listOwns = useSharedValue(false)
  /** The current touch landed on the scroll view. */
  const touchInScroll = useSharedValue(false)
  /** Drag-to-dismiss exit: 0 none, 1 animating, 2 finished. */
  const dragPhase = useSharedValue(0)

  const scrollRef = useAnimatedRef<any>()
  const panelRef = useAnimatedRef<any>()
  const scrollY = useSharedValue(0)
  const scrollMounted = useSharedValue(false)

  const restFraction = Math.min(1, Math.max(0, parseFloat(maxHeight) / 100))
  const topGap = insets.top + Spacing.two
  const bottomPad = Math.max(insets.bottom, Spacing.three)

  useEffect(() => {
    onOpenedRef.current = onOpened
    onDismissedRef.current = onDismissed
    onCloseRef.current = onClose
    visibleRef.current = visible
  }, [onClose, onDismissed, onOpened, visible])

  // Bumped by the drag-to-dismiss gesture; the effect forwards it to onClose.
  const [closeRequest, setCloseRequest] = useState(0)
  useEffect(() => {
    if (closeRequest > 0) onCloseRef.current()
  }, [closeRequest])
  const requestClose = useCallback(() => setCloseRequest((count) => count + 1), [])

  const finishClose = useCallback(() => {
    // Reopened while the exit animation was finishing.
    if (visibleRef.current) return
    dragPhase.set(0)
    setClosing(false)
    expansion.set(0)
    if (shownRef.current) {
      shownRef.current = false
      onDismissedRef.current?.()
    }
  }, [dragPhase, expansion])

  // Bumped when a drag-dismiss exit lands. If the parent already hid the sheet,
  // finish now; otherwise the visibility effect will.
  const [dragDone, setDragDone] = useState(0)
  useEffect(() => {
    if (dragDone > 0) finishClose()
  }, [dragDone, finishClose])
  const markDragDone = useCallback(() => setDragDone((count) => count + 1), [])

  // Track visibility edges during render so the modal stays up while the exit
  // animation runs, and a sheet reopened mid-exit doesn't stay stuck "closing".
  if (wasVisible !== visible) {
    setWasVisible(visible)
    setClosing(!visible)
  }

  useEffect(() => {
    const finishOpen = () => {
      if (visibleRef.current) onOpenedRef.current?.()
    }
    const animateOpen = () => {
      offset.set(
        withTiming(0, { duration: OPEN_MS, easing: Easing.out(Easing.cubic) }, (finished) => {
          if (finished) scheduleOnRN(finishOpen)
        })
      )
    }
    if (visible) {
      shownRef.current = true
      dragPhase.set(0)
      // The open animation starts once the panel has been measured.
      if (panelHeight.get() > 0) {
        animateOpen()
      } else {
        pendingOpen.current = animateOpen
      }
    } else {
      pendingOpen.current = null
      // Let the keyboard drop with the sheet instead of after the modal is gone.
      if (shownRef.current) Keyboard.dismiss()
      const phase = dragPhase.get()
      if (phase === 2) {
        finishClose()
      } else if (phase !== 1) {
        const to = (panelHeight.get() || rootHeight.get()) + 24
        offset.set(
          withTiming(to, { duration: CLOSE_MS, easing: Easing.in(Easing.cubic) }, (finished) => {
            if (finished) scheduleOnRN(finishClose)
          })
        )
      }
      // phase 1: the drag's own exit is still running and reports back via markDragDone.
    }
  }, [dragPhase, finishClose, offset, panelHeight, rootHeight, visible])

  const handlePanelLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const height = event.nativeEvent.layout.height
      panelHeight.set(height)
      const open = pendingOpen.current
      if (open) {
        pendingOpen.current = null
        offset.set(height + 24)
        open()
      }
    },
    [offset, panelHeight]
  )

  const handleRootLayout = useCallback(
    (event: LayoutChangeEvent) => rootHeight.set(event.nativeEvent.layout.height),
    [rootHeight]
  )

  // Only here so the list and the sheet's pan can run together.
  const scrollGesture = useMemo(() => Gesture.Native(), [])

  const keyboardHeight = keyboard.height
  const pan = useMemo(() => {
    const maxExpansion = () => {
      'worklet'
      if (!expandable) return 0
      const { rest, available } = sheetBounds(rootHeight.get(), restFraction, topGap)
      return Math.max(0, available - rest)
    }

    return Gesture.Pan()
      .enabled(visible)
      .activeOffsetY([-8, 8])
      .failOffsetX([-16, 16])
      .simultaneousWithExternalGesture(scrollGesture)
      // measure() runs on the UI thread at touch-down, not during render.
      // eslint-disable-next-line react-hooks/refs
      .onBegin((event) => {
        // Decide at touch-down, before this drag has scrolled anything.
        let inList = false
        if (scrollMounted.get()) {
          // event.y is relative to the panel, so compare against the list's
          // offset within the panel.
          const list = measure(scrollRef)
          const panel = measure(panelRef)
          if (list && panel) {
            const top = list.pageY - panel.pageY
            inList = event.y >= top && event.y <= top + list.height
          }
        }
        touchInScroll.set(inList)
        // A drag that starts on a scrolled list belongs to the list until release.
        listOwns.set(inList && scrollY.get() > 1)
      })
      .onStart(() => {
        lastY.set(0)
        lockY.set(scrollY.get())
      })
      .onUpdate((event) => {
        const delta = event.translationY - lastY.get()
        lastY.set(event.translationY)
        if (listOwns.get()) return
        const inScroll = touchInScroll.get()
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
        } else if (delta > 0) {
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
          if (moved) {
            // Hold the list still while the sheet itself is moving.
            scrollTo(scrollRef, 0, lockY.get(), false)
          } else {
            lockY.set(scrollY.get())
            // The list took over (e.g. the sheet hit full height). Keep it the
            // list's so scrolling back to the top doesn't pull the sheet down.
            if (scrollY.get() > 1) listOwns.set(true)
          }
        }
      })
      .onFinalize(() => {
        touchInScroll.set(false)
      })
      .onEnd((event) => {
        if (listOwns.get()) return
        const velocity = event.velocityY
        const pulled = offset.get()
        if (pulled > 0) {
          const height = panelHeight.get()
          const far = pulled > height * DISMISS_FRACTION && velocity > -300
          const flick = pulled > FLICK_MIN_PULL && velocity > DISMISS_VELOCITY
          if (far || flick) {
            // Carry the finger's speed straight into the exit on the UI thread
            // instead of waiting for React to hide the sheet.
            const to = height + 24
            const speed = Math.max(velocity, 1200)
            const duration = Math.min(280, Math.max(140, ((2 * (to - pulled)) / speed) * 1000))
            dragPhase.set(1)
            offset.set(
              withTiming(to, { duration, easing: Easing.out(Easing.quad) }, (finished) => {
                if (!finished) return
                dragPhase.set(2)
                scheduleOnRN(markDragDone)
              })
            )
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
    dragPhase,
    expandable,
    expansion,
    lastY,
    listOwns,
    lockY,
    markDragDone,
    offset,
    panelHeight,
    panelRef,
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
    const { rest, available } = sheetBounds(rootHeight.get(), restFraction, topGap)
    const cap = Math.min(available, rest + expansion.get())
    // Pad the content above the keyboard rather than lifting the panel, so a
    // full sheet's top edge stays put as the keyboard comes and goes.
    const keyboard = -keyboardHeight.get()
    const paddingBottom = keyboard > 0 ? Math.max(bottomPad, keyboard + Spacing.two) : bottomPad
    const transform = [{ translateY: offset.get() }]
    return fill
      ? { height: cap, maxHeight: cap, paddingBottom, transform }
      : { maxHeight: cap, paddingBottom, transform }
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
            ref={panelRef}
            onLayout={handlePanelLayout}
            style={[
              styles.panel,
              {
                backgroundColor: colors.background,
                borderColor: colors.chromeButtonBorder,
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

/** `available` is the tallest the sheet may get, `rest` its normal height. */
function sheetBounds(root: number, restFraction: number, topGap: number) {
  'worklet'
  const available = Math.max(0, root - topGap)
  return { available, rest: Math.min(available, root * restFraction) }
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
  // Tracked on the UI thread; a busy JS thread (heavy chat) would report it late.
  useScrollOffset(binding?.ref ?? null, binding?.scrollY)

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
  // Always pass an onScroll so native scroll events are emitted.
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => childOnScroll?.(event)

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
