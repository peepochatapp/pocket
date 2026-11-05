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
  type PanGesture,
} from 'react-native-gesture-handler'
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller'
import Animated, {
  Easing,
  makeMutable,
  measure,
  scrollTo,
  useAnimatedReaction,
  useDerivedValue,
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

import { SnackbarSlot } from '@/components/ui/snackbar'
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
  /**
   * Let the sheet be dragged up to full height. Defaults to `fill`. A sheet
   * sized to its content grows from that size; give the content `flexGrow: 1`
   * to fill the extra room.
   */
  expandable?: boolean
  /** Runs once the sheet has finished animating in. */
  onOpened?: () => void
  /** Runs once the sheet has finished animating out. */
  onDismissed?: () => void
  /** Drawn behind the grabber and content, clipped to the sheet's corners. */
  background?: ReactNode
  /**
   * Pinned below the content on a tinted tray that runs to the bottom edge.
   * For actions, so they never read as part of the information above.
   */
  footer?: ReactNode
}

const OPEN_MS = 260
const CLOSE_MS = 200
const SPRING = { damping: 26, stiffness: 260, mass: 0.8 }
/** Drag past this share of the sheet's height to dismiss it. */
const DISMISS_FRACTION = 0.3
const DISMISS_VELOCITY = 900
/** A fast flick only dismisses once the sheet has visibly moved this far. */
const FLICK_MIN_PULL = 48
/** Vertical travel before the sheet decides whether a drag is its own. */
const DRAG_START = 8
/** Sideways travel that hands the touch to whatever is under it. */
const SIDEWAYS_FAIL = 16

type ScrollBinding = {
  gesture: NativeGesture
  /** The sheet's drag; scroll views that shouldn't move the sheet block it. */
  pan: PanGesture
  ref: AnimatedRef<any>
  scrollY: SharedValue<number>
  mounted: SharedValue<boolean>
}

const SheetScrollContext = createContext<ScrollBinding | null>(null)
const SheetExpansionContext = createContext<SharedValue<number> | null>(null)

/**
 * How far an expandable sheet has been dragged open, from 0 at rest to 1 at
 * full height. Always 0 outside a sheet.
 */
export function useSheetExpansion(): SharedValue<number> {
  const fallback = useSharedValue(0)
  return useContext(SheetExpansionContext) ?? fallback
}

/** How far a covered sheet shrinks, and how much of its top edge stays visible. */
const STACK_SCALE = 0.06
const STACK_PEEK = 14
/** A stacked sheet's backdrop is lighter so the layers below don't go black. */
const STACKED_BACKDROP = 0.45

/** Per open sheet, bottom first: how far it has come in (0 to 1) and its height. */
type StackEntry = { progress: number; height: number }
const stackInfo = makeMutable<StackEntry[]>([])
/** Each open sheet's depth value, bottom first. */
const sheetStack: SharedValue<number>[] = []

function joinStack(depth: SharedValue<number>) {
  if (sheetStack.includes(depth)) return
  sheetStack.push(depth)
  depth.set(sheetStack.length - 1)
}

function leaveStack(depth: SharedValue<number>) {
  const index = sheetStack.indexOf(depth)
  if (index === -1) return
  sheetStack.splice(index, 1)
  depth.set(-1)
  sheetStack.forEach((other, i) => other.set(i))
  stackInfo.set(stackInfo.get().filter((_, i) => i !== index))
}

/**
 * Bottom sheet with a dimmed backdrop. Drag down to dismiss; expandable sheets
 * can also be dragged up to full height. Stays mounted until it has animated out.
 *
 * Wrap a scroll view inside it in `SheetScrollable` so drags hand off between
 * the list and the sheet.
 */
export function Sheet(props: Props) {
  const { visible } = props
  const [closing, setClosing] = useState(false)
  const [wasVisible, setWasVisible] = useState(visible)

  // Track visibility edges during render so the modal stays up while the exit
  // animation runs, and a sheet reopened mid-exit doesn't stay stuck "closing".
  if (wasVisible !== visible) {
    setWasVisible(visible)
    setClosing(!visible)
  }

  // Closed sheets mount nothing, so their animations and gestures cost nothing.
  if (!visible && !closing) return null
  return <SheetPanel {...props} setClosing={setClosing} />
}

function SheetPanel({
  visible,
  onClose,
  children,
  maxHeight = '70%',
  fill = false,
  expandable = fill,
  onOpened,
  onDismissed,
  background,
  footer,
  setClosing,
}: Props & { setClosing: (closing: boolean) => void }) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const window = useWindowDimensions()
  const keyboard = useReanimatedKeyboardAnimation()
  const onOpenedRef = useRef(onOpened)
  const onDismissedRef = useRef(onDismissed)
  const onCloseRef = useRef(onClose)
  const visibleRef = useRef(visible)
  // Only report a dismissal after a show.
  const shownRef = useRef(false)
  const pendingOpen = useRef<(() => void) | null>(null)

  /** Pixels the panel is pushed down from its resting spot. */
  const offset = useSharedValue(window.height)
  /** Pixels the panel has grown above its resting height. */
  const expansion = useSharedValue(0)
  const panelHeight = useSharedValue(0)
  /** The panel's height before any expansion. */
  const restHeight = useSharedValue(0)
  const rootHeight = useSharedValue(window.height)
  const lastY = useSharedValue(0)
  const lockY = useSharedValue(0)
  /** The current touch landed on the scroll view. */
  const touchInScroll = useSharedValue(false)
  /** Where the current touch started, in screen coordinates. */
  const startX = useSharedValue(0)
  const startY = useSharedValue(0)
  /** The current touch has already been claimed by the sheet or let go. */
  const decided = useSharedValue(false)
  /** Drag-to-dismiss exit: 0 none, 1 animating, 2 finished. */
  const dragPhase = useSharedValue(0)

  /** Position in the sheet stack; -1 when not open. */
  const depth = useSharedValue(-1)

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

  // Join the stack when shown and leave once the exit finishes, so the sheet
  // below grows back in step with this one leaving.
  useEffect(() => {
    if (visible) joinStack(depth)
  }, [depth, visible])
  useEffect(() => () => leaveStack(depth), [depth])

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
    // Forget the old height so the next open waits for its own layout, and
    // park the panel below the screen until then.
    panelHeight.set(0)
    restHeight.set(0)
    offset.set(rootHeight.get() + 24)
    leaveStack(depth)
    if (shownRef.current) {
      shownRef.current = false
      onDismissedRef.current?.()
    }
  }, [depth, dragPhase, expansion, offset, panelHeight, restHeight, rootHeight, setClosing])

  // Bumped when a drag-dismiss exit lands. If the parent already hid the sheet,
  // finish now; otherwise the visibility effect will.
  const [dragDone, setDragDone] = useState(0)
  useEffect(() => {
    if (dragDone > 0) finishClose()
  }, [dragDone, finishClose])
  const markDragDone = useCallback(() => setDragDone((count) => count + 1), [])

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
      if (expansion.get() === 0) restHeight.set(height)
      const open = pendingOpen.current
      if (open) {
        pendingOpen.current = null
        offset.set(height + 24)
        open()
      }
    },
    [expansion, offset, panelHeight, restHeight]
  )

  const handleRootLayout = useCallback(
    (event: LayoutChangeEvent) => rootHeight.set(event.nativeEvent.layout.height),
    [rootHeight]
  )

  // Only here so the list and the sheet's pan can run together.
  const scrollGesture = useMemo(() => Gesture.Native(), [])

  const keyboardHeight = keyboard.height
  const maxExpansion = useCallback(() => {
    'worklet'
    if (!expandable) return 0
    const { rest, available } = sheetBounds(rootHeight.get(), restFraction, topGap)
    const base = fill ? rest : Math.min(rest, restHeight.get() || rest)
    return Math.max(0, available - base)
  }, [expandable, fill, restFraction, restHeight, rootHeight, topGap])

  const expandProgress = useDerivedValue(() => {
    const limit = maxExpansion()
    return limit > 0 ? Math.min(1, Math.max(0, expansion.get() / limit)) : 0
  })

  const pan = useMemo(() => {

    // Activation is decided by hand so the sheet only takes a drag the list
    // can't use. If it activated on distance alone, it could win the race with
    // the list's own touch slop, and Android would cancel the list's scroll.
    return Gesture.Pan()
      .enabled(visible)
      .manualActivation(true)
      .simultaneousWithExternalGesture(scrollGesture)
      // measure() runs on the UI thread at touch-down, not during render.
      // eslint-disable-next-line react-hooks/refs
      .onTouchesDown((event) => {
        const touch = event.allTouches[0]
        if (!touch) return
        if (event.numberOfTouches > 1) return
        decided.set(false)
        startX.set(touch.absoluteX)
        startY.set(touch.absoluteY)
        let inList = false
        if (scrollMounted.get()) {
          // touch.y is relative to the panel, so compare against the list's
          // offset within the panel.
          const list = measure(scrollRef)
          const panel = measure(panelRef)
          if (list && panel) {
            const top = list.pageY - panel.pageY
            inList = touch.y >= top && touch.y <= top + list.height
          }
        }
        touchInScroll.set(inList)
      })
      .onTouchesMove((event, manager) => {
        const touch = event.allTouches[0]
        if (!touch || decided.get()) return
        const claim = (take: boolean) => {
          decided.set(true)
          if (take) manager.activate()
          else manager.fail()
        }
        const dx = touch.absoluteX - startX.get()
        const dy = touch.absoluteY - startY.get()
        // Sideways swipes belong to whatever is under the finger (pagers, carousels).
        if (Math.abs(dx) > SIDEWAYS_FAIL && Math.abs(dx) > Math.abs(dy)) {
          claim(false)
          return
        }
        if (Math.abs(dy) < DRAG_START) return
        if (!touchInScroll.get()) {
          claim(true)
          return
        }
        const canGrow = expansion.get() < maxExpansion() - 0.5 || offset.get() > 0
        const atTop = scrollY.get() <= 1
        // On the list: pull the sheet down only from the top of the list, and
        // grow it before the list scrolls. Anything else is the list's.
        claim((dy > 0 && atTop) || (dy < 0 && canGrow))
      })
      .onStart((event) => {
        lastY.set(event.translationY)
        lockY.set(scrollY.get())
      })
      .onUpdate((event) => {
        const delta = event.translationY - lastY.get()
        lastY.set(event.translationY)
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
          }
        }
      })
      .onFinalize(() => {
        touchInScroll.set(false)
      })
      .onEnd((event) => {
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
    expansion,
    lastY,
    startX,
    startY,
    decided,
    lockY,
    markDragDone,
    maxExpansion,
    offset,
    panelHeight,
    panelRef,
    requestClose,
    scrollGesture,
    scrollMounted,
    scrollRef,
    scrollY,
    touchInScroll,
    visible,
  ])

  const scrollBinding = useMemo<ScrollBinding>(
    () => ({ gesture: scrollGesture, pan, ref: scrollRef, scrollY, mounted: scrollMounted }),
    [pan, scrollGesture, scrollMounted, scrollRef, scrollY]
  )

  // Tell the sheet below how far this one has come in, so it shrinks while
  // this opens and grows back while it's dragged down or closes.
  useAnimatedReaction(
    () => {
      const height = panelHeight.get()
      const progress = height > 0 ? Math.min(1, Math.max(0, 1 - offset.get() / height)) : 0
      return { progress, height, at: depth.get() }
    },
    ({ progress, height, at }) => {
      if (at < 0) return
      const entries = stackInfo.get().slice()
      entries[at] = { progress, height }
      stackInfo.set(entries)
    }
  )

  const backdropStyle = useAnimatedStyle(() => {
    const height = panelHeight.get()
    if (height <= 0) return { opacity: 0 }
    const shown = Math.min(1, Math.max(0, 1 - offset.get() / height))
    return { opacity: depth.get() > 0 ? shown * STACKED_BACKDROP : shown }
  })

  const panelStyle = useAnimatedStyle(() => {
    const { rest, available } = sheetBounds(rootHeight.get(), restFraction, topGap)
    const cap = Math.min(available, rest + expansion.get())
    // Pad the content above the keyboard rather than lifting the panel, so a
    // full sheet's top edge stays put as the keyboard comes and goes.
    const keyboard = -keyboardHeight.get()
    const paddingBottom = keyboard > 0 ? Math.max(bottomPad, keyboard + Spacing.two) : bottomPad
    // Covered by another sheet: shrink from the bottom edge and rise so the
    // top edge peeks out above the sheet in front.
    const at = depth.get()
    const above = at >= 0 ? stackInfo.get()[at + 1] : undefined
    const covered = above?.progress ?? 0
    const scale = 1 - STACK_SCALE * covered
    let lift = 0
    if (above && covered > 0) {
      const height = panelHeight.get()
      const root = rootHeight.get()
      const wanted = height * scale - (above.height + STACK_PEEK)
      // Don't push the top edge up under the status bar.
      const highest = height * scale - (root - topGap)
      lift = Math.max(highest, Math.min(0, wanted)) * covered
    }
    const transform = [{ translateY: offset.get() + lift }, { scale }]
    if (fill) return { height: cap, maxHeight: cap, paddingBottom, transform }
    // A content-sized sheet grows from its resting height while expanded.
    const grown = expansion.get()
    const minHeight = grown > 0 ? Math.min(available, restHeight.get() + grown) : undefined
    return { minHeight, maxHeight: cap, paddingBottom, transform }
  })

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}>
      <GestureHandlerRootView style={styles.root} onLayout={handleRootLayout}>
        <Animated.View
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.sheetBackdrop }, backdropStyle]}>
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
            <SheetExpansionContext.Provider value={expandProgress}>
              {background ? (
                <View style={styles.background} pointerEvents="none">
                  {background}
                </View>
              ) : null}
              <View style={[styles.grabber, { backgroundColor: colors.backgroundSelected }]} />
              <SheetScrollContext.Provider value={scrollBinding}>{children}</SheetScrollContext.Provider>
              {footer ? (
                <View
                  style={[
                    styles.footer,
                    {
                      backgroundColor: colors.tray,
                      borderTopColor: colors.inputBorder,
                      // Run the tray through the safe-area padding below it, with
                      // extra room so the buttons sit clear of the gesture bar.
                      marginBottom: -bottomPad,
                      paddingBottom: bottomPad + Spacing.two,
                    },
                  ]}>
                  {footer}
                </View>
              ) : null}
            </SheetExpansionContext.Provider>
          </Animated.View>
        </GestureDetector>
        {/* Snackbars from actions in the sheet show over it, not behind it. */}
        <SnackbarSlot bottom={bottomPad + Spacing.two} />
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

type SheetScrollableProps = {
  children: ReactElement<ScrollableProps>
  /**
   * For sheets with several scroll views (swipeable pages, a sidebar): only
   * the active one hands drags back and forth with the sheet. Inactive ones
   * just scroll, and dragging on them never moves the sheet. Defaults to true.
   */
  active?: boolean
  /** Where this scroll view is scrolled to, read when it becomes active. */
  offsetRef?: { readonly current: number }
}

/**
 * Wraps the scroll view (ScrollView, FlatList, SectionList) inside a Sheet so
 * dragging hands off between the list and the sheet. Only one may be active
 * per sheet at a time. A `ref` on the child is kept.
 */
export function SheetScrollable({ children, active = true, offsetRef }: SheetScrollableProps) {
  const binding = useContext(SheetScrollContext)
  const bound = binding && active ? binding : null
  // Tracked on the UI thread; a busy JS thread (heavy chat) would report it late.
  useScrollOffset(bound?.ref ?? null, bound?.scrollY)
  // Inactive lists still need a detector so switching pages doesn't remount
  // them, and it keeps the sheet from stealing their scroll.
  const sheetPan = binding?.pan
  const idleGesture = useMemo(() => {
    const gesture = Gesture.Native()
    return sheetPan ? gesture.blocksExternalGesture(sheetPan) : gesture
  }, [sheetPan])

  useEffect(() => {
    if (!bound) return
    bound.mounted.set(true)
    bound.scrollY.set(offsetRef?.current ?? 0)
    return () => {
      bound.mounted.set(false)
      bound.scrollY.set(0)
    }
  }, [bound, offsetRef])

  const childRef = (children.props as { ref?: unknown }).ref
  const boundRef = bound?.ref
  const ref = useMemo(() => mergeRefs(boundRef, childRef), [boundRef, childRef])

  if (!binding) return children

  const childOnScroll = children.props.onScroll
  // Always pass an onScroll so native scroll events are emitted. Also report
  // the offset from here, in case the UI-thread tracking misses an update.
  const scrollY = bound?.scrollY
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollY?.set(event.nativeEvent.contentOffset.y)
    childOnScroll?.(event)
  }

  return (
    <GestureDetector gesture={bound ? bound.gesture : idleGesture}>
      {cloneElement(children as ReactElement<Record<string, unknown>>, {
        ref,
        onScroll,
        scrollEventThrottle: 16,
        bounces: false,
        overScrollMode: 'never',
      })}
    </GestureDetector>
  )
}

function mergeRefs(...refs: unknown[]) {
  const live = refs.filter(Boolean)
  if (live.length <= 1) return live[0]
  return (node: unknown) => {
    for (const ref of live) {
      if (typeof ref === 'function') ref(node)
      else (ref as { current: unknown }).current = node
    }
  }
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  panel: {
    transformOrigin: 'bottom',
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
  footer: {
    marginTop: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.four - 4,
    paddingTop: Spacing.three,
    gap: Spacing.three - 4,
  },
  grabber: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    marginBottom: Spacing.two,
  },
})
