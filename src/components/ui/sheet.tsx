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
  type LegacyPanGesture,
} from 'react-native-gesture-handler'
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller'
import Animated, {
  Easing,
  FadeIn,
  LayoutAnimationConfig,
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
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets'

import { SnackbarSlot } from '@/components/ui/snackbar'
import { Shape, Spacing } from '@/constants/theme'
import { SHEET_MAX_WIDTH, useWideLayout } from '@/hooks/use-adaptive-layout'
import { useBottomInset } from '@/hooks/use-bottom-inset'
import { useTheme } from '@/hooks/use-theme'

type Props = {
  visible: boolean
  onClose: () => void
  children: ReactNode
  maxHeight?: `${number}%`
  fill?: boolean
  expandable?: boolean
  expandBy?: number
  resizable?: boolean
  onBack?: () => void
  onOpened?: () => void
  onDismissed?: () => void
  background?: ReactNode
  footer?: ReactNode
  baseColor?: string
}

const OPEN_MS = 260
const CLOSE_MS = 200
const SPRING = { damping: 26, stiffness: 260, mass: 0.8 }
const DISMISS_FRACTION = 0.3
const DISMISS_VELOCITY = 900
const FLICK_MIN_PULL = 48
const DRAG_START = 8
const SIDEWAYS_FAIL = 16

type ScrollBinding = {
  pan: LegacyPanGesture
  ref: AnimatedRef<any>
  scrollY: SharedValue<number>
  mounted: SharedValue<boolean>
}

const SheetScrollContext = createContext<ScrollBinding | null>(null)
const SheetExpansionContext = createContext<SharedValue<number> | null>(null)

export function useSheetExpansion(): SharedValue<number> {
  const fallback = useSharedValue(0)
  return useContext(SheetExpansionContext) ?? fallback
}

type Resize = { chrome: number; maxContent: number }

const SheetResizeContext = createContext<(update: () => void) => void>((update) => update())

export function useSheetResize() {
  return useContext(SheetResizeContext)
}

const STACK_SCALE = 0.06
const STACK_PEEK = 14
const STACKED_BACKDROP = 0.45

type StackEntry = { progress: number; height: number }
const stackInfo = makeMutable<StackEntry[]>([])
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
  expandBy,
  resizable = false,
  onBack,
  onOpened,
  onDismissed,
  background,
  footer,
  baseColor,
  setClosing,
}: Props & { setClosing: (closing: boolean) => void }) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const bottomInset = useBottomInset()
  const window = useWindowDimensions()
  const wide = useWideLayout()
  const keyboard = useReanimatedKeyboardAnimation()
  const onOpenedRef = useRef(onOpened)
  const onDismissedRef = useRef(onDismissed)
  const onCloseRef = useRef(onClose)
  const visibleRef = useRef(visible)
  const shownRef = useRef(false)
  const pendingOpen = useRef<(() => void) | null>(null)

  const offset = useSharedValue(window.height)
  const expansion = useSharedValue(0)
  const panelHeight = useSharedValue(0)
  const restHeight = useSharedValue(0)
  const rootHeight = useSharedValue(window.height)
  const lastY = useSharedValue(0)
  const lockY = useSharedValue(0)
  const touchInScroll = useSharedValue(false)
  const startX = useSharedValue(0)
  const startY = useSharedValue(0)
  const decided = useSharedValue(false)
  const dragPhase = useSharedValue(0)

  const [resize, setResize] = useState<Resize | null>(null)
  const [contentKey, setContentKey] = useState(0)
  const pendingUpdate = useRef<(() => void) | null>(null)
  const resizing = useSharedValue(false)
  const resizeHeight = useSharedValue(0)
  const resizeTarget = useSharedValue(0)

  const depth = useSharedValue(-1)

  const scrollRef = useAnimatedRef<any>()
  const panelRef = useAnimatedRef<any>()
  const scrollY = useSharedValue(0)
  const scrollMounted = useSharedValue(false)

  const restFraction = Math.min(1, Math.max(0, parseFloat(maxHeight) / 100))
  const topGap = insets.top + Spacing.two
  const topGapValue = useSharedValue(topGap)
  const dragging = useSharedValue(false)
  const bottomPad = Math.max(bottomInset, Spacing.three)

  useEffect(() => {
    onOpenedRef.current = onOpened
    onDismissedRef.current = onDismissed
    onCloseRef.current = onClose
    visibleRef.current = visible
  }, [onClose, onDismissed, onOpened, visible])

  useEffect(() => {
    if (visible) joinStack(depth)
  }, [depth, visible])
  useEffect(() => () => leaveStack(depth), [depth])

  const [closeRequest, setCloseRequest] = useState(0)
  useEffect(() => {
    if (closeRequest > 0) onCloseRef.current()
  }, [closeRequest])
  const requestClose = useCallback(() => setCloseRequest((count) => count + 1), [])

  const finishClose = useCallback(() => {
    if (visibleRef.current) return
    dragPhase.set(0)
    setClosing(false)
    expansion.set(0)
    panelHeight.set(0)
    restHeight.set(0)
    offset.set(rootHeight.get() + 24)
    leaveStack(depth)
    if (shownRef.current) {
      shownRef.current = false
      onDismissedRef.current?.()
    }
  }, [depth, dragPhase, expansion, offset, panelHeight, restHeight, rootHeight, setClosing])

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
        }),
      )
    }
    if (visible) {
      shownRef.current = true
      dragPhase.set(0)
      if (panelHeight.get() > 0) {
        animateOpen()
      } else {
        pendingOpen.current = animateOpen
      }
    } else {
      pendingOpen.current = null
      if (shownRef.current) Keyboard.dismiss()
      const phase = dragPhase.get()
      if (phase === 2) {
        finishClose()
      } else if (phase !== 1) {
        const to = (panelHeight.get() || rootHeight.get()) + 24
        offset.set(
          withTiming(to, { duration: CLOSE_MS, easing: Easing.in(Easing.cubic) }, (finished) => {
            if (finished) scheduleOnRN(finishClose)
          }),
        )
      }
    }
  }, [dragPhase, finishClose, offset, panelHeight, rootHeight, visible])

  const handlePanelLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const height = event.nativeEvent.layout.height
      panelHeight.set(height)
      if (expansion.get() === 0 && !resizing.get()) restHeight.set(height)
      const open = pendingOpen.current
      if (open) {
        pendingOpen.current = null
        offset.set(height + 24)
        open()
      }
    },
    [expansion, offset, panelHeight, resizing, restHeight],
  )

  const handleRootLayout = useCallback(
    (event: LayoutChangeEvent) => rootHeight.set(event.nativeEvent.layout.height),
    [rootHeight],
  )

  const keyboardHeight = keyboard.height
  const maxExpansion = useCallback(() => {
    'worklet'
    if (!expandable || resizing.get()) return 0
    const { rest, available } = sheetBounds(rootHeight.get(), restFraction, topGapValue.get())
    const base = fill ? rest : Math.min(rest, restHeight.get() || rest)
    const room = Math.max(0, available - base)
    return expandBy === undefined ? room : Math.min(room, Math.max(0, expandBy))
  }, [expandBy, expandable, fill, resizing, restFraction, restHeight, rootHeight, topGapValue])

  const commitResize = useCallback((next: Resize) => {
    const update = pendingUpdate.current
    if (!update) return
    pendingUpdate.current = null
    setResize(next)
    setContentKey((key) => key + 1)
    update()
  }, [])

  const requestResize = useCallback(
    (update: () => void) => {
      if (!resizable || fill) {
        update()
        return
      }
      pendingUpdate.current = update
      // The current height is locked on the UI thread before the new content
      // mounts, so the panel never jumps to its new size for a frame.
      scheduleOnUI(() => {
        'worklet'
        const height = panelHeight.get()
        const { rest } = sheetBounds(rootHeight.get(), restFraction, topGapValue.get())
        const chrome = PANEL_TOP + sheetPadding(-keyboardHeight.get(), bottomPad)
        resizeHeight.set(height)
        resizeTarget.set(height)
        resizing.set(true)
        expansion.set(0)
        scheduleOnRN(commitResize, { chrome, maxContent: Math.max(0, rest - chrome) })
      })
    },
    [
      bottomPad,
      commitResize,
      expansion,
      fill,
      keyboardHeight,
      panelHeight,
      resizable,
      resizeHeight,
      resizeTarget,
      resizing,
      restFraction,
      rootHeight,
      topGapValue,
    ],
  )

  const finishResize = useCallback(() => setResize(null), [])

  const handleContentLayout = (event: LayoutChangeEvent) => {
    if (!resize) return
    const target = event.nativeEvent.layout.height + resize.chrome
    resizeTarget.set(target)
    resizeHeight.set(
      withTiming(target, { duration: OPEN_MS, easing: Easing.out(Easing.cubic) }, (finished) => {
        if (finished) scheduleOnRN(finishResize)
      }),
    )
  }

  useEffect(() => {
    if (resize || !resizing.get()) return
    restHeight.set(resizeTarget.get())
    resizing.set(false)
  }, [resize, resizeTarget, resizing, restHeight])

  useEffect(() => {
    topGapValue.set(topGap)
  }, [topGap, topGapValue])

  useAnimatedReaction(
    () => maxExpansion(),
    (limit, previous) => {
      if (previous === null || previous === limit || dragging.get()) return
      const grown = expansion.get()
      if (grown <= 0) return
      expansion.set(previous > 0 && grown / previous >= 0.5 ? limit : 0)
    },
    [maxExpansion],
  )

  const expandProgress = useDerivedValue(() => {
    const limit = maxExpansion()
    return limit > 0 ? Math.min(1, Math.max(0, expansion.get() / limit)) : 0
  })

  const pan = useMemo(() => {
    // Activation is decided by hand so the sheet only takes a drag the list
    // can't use. If it activated on distance alone, it could win the race with
    // the list's own touch slop, and Android would cancel the list's scroll.
    return (
      Gesture.Pan()
        .enabled(visible)
        .manualActivation(true)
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
          claim((dy > 0 && atTop) || (dy < 0 && canGrow))
        })
        .onStart((event) => {
          dragging.set(true)
          lastY.set(event.translationY)
          lockY.set(scrollY.get())
        })
        .onUpdate((event) => {
          const delta = event.translationY - lastY.get()
          lastY.set(event.translationY)
          const inScroll = touchInScroll.get()
          let moved = false

          if (delta < 0) {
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
              scrollTo(scrollRef, 0, lockY.get(), false)
            } else {
              lockY.set(scrollY.get())
            }
          }
        })
        .onFinalize(() => {
          dragging.set(false)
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
              const to = height + 24
              const speed = Math.max(velocity, 1200)
              const duration = Math.min(280, Math.max(140, ((2 * (to - pulled)) / speed) * 1000))
              dragPhase.set(1)
              offset.set(
                withTiming(to, { duration, easing: Easing.out(Easing.quad) }, (finished) => {
                  if (!finished) return
                  dragPhase.set(2)
                  scheduleOnRN(markDragDone)
                }),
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
    )
  }, [
    dragPhase,
    dragging,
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
    scrollMounted,
    scrollRef,
    scrollY,
    touchInScroll,
    visible,
  ])

  const scrollBinding = useMemo<ScrollBinding>(
    () => ({ pan, ref: scrollRef, scrollY, mounted: scrollMounted }),
    [pan, scrollMounted, scrollRef, scrollY],
  )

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
    },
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
    const paddingBottom = sheetPadding(-keyboardHeight.get(), bottomPad)
    const at = depth.get()
    const above = at >= 0 ? stackInfo.get()[at + 1] : undefined
    const covered = above?.progress ?? 0
    const scale = 1 - STACK_SCALE * covered
    let lift = 0
    if (above && covered > 0) {
      const height = panelHeight.get()
      const root = rootHeight.get()
      const wanted = height * scale - (above.height + STACK_PEEK)
      const highest = height * scale - (root - topGap)
      lift = Math.max(highest, Math.min(0, wanted)) * covered
    }
    const transform = [{ translateY: offset.get() + lift }, { scale }]
    if (fill) return { height: cap, maxHeight: cap, paddingBottom, transform }
    if (resizing.get()) {
      return {
        height: resizeHeight.get(),
        minHeight: 0,
        maxHeight: available,
        paddingBottom,
        transform,
      }
    }
    const grown = expansion.get()
    const minHeight = grown > 0 ? Math.min(available, restHeight.get() + grown) : 0
    return { height: 'auto' as const, minHeight, maxHeight: cap, paddingBottom, transform }
  })

  const footerStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateY: resizing.get() ? Math.max(0, resizeHeight.get() - resizeTarget.get()) : 0,
      },
    ],
  }))

  const baseStyle = useAnimatedStyle(() => ({
    height: sheetPadding(-keyboardHeight.get(), bottomPad),
  }))

  const content = (
    <>
      <SheetScrollContext.Provider value={scrollBinding}>{children}</SheetScrollContext.Provider>
      {footer ? (
        <Animated.View
          style={[
            styles.footer,
            {
              backgroundColor: colors.tray,
              borderTopColor: colors.inputBorder,
              marginBottom: -bottomPad,
              paddingBottom: bottomPad + Spacing.two,
            },
            footerStyle,
          ]}
        >
          {footer}
        </Animated.View>
      ) : null}
    </>
  )

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onBack ? () => requestResize(onBack) : onClose}
    >
      <GestureHandlerRootView style={styles.root} onLayout={handleRootLayout}>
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
              wide && styles.widePanel,
              panelStyle,
            ]}
          >
            <SheetExpansionContext.Provider value={expandProgress}>
              {background ? (
                <View style={styles.background} pointerEvents="none">
                  {background}
                </View>
              ) : null}
              {baseColor ? (
                <Animated.View
                  pointerEvents="none"
                  style={[styles.base, { backgroundColor: baseColor }, baseStyle]}
                />
              ) : null}
              <View style={[styles.grabber, { backgroundColor: colors.textSecondary }]} />
              {resizable ? (
                <SheetResizeContext.Provider value={requestResize}>
                  <Animated.View
                    key={contentKey}
                    entering={contentKey > 0 ? FadeIn.duration(OPEN_MS) : undefined}
                    onLayout={handleContentLayout}
                    style={
                      resize
                        ? { flexGrow: 0, flexShrink: 0, maxHeight: resize.maxContent }
                        : styles.content
                    }
                  >
                    <LayoutAnimationConfig skipExiting>{content}</LayoutAnimationConfig>
                  </Animated.View>
                </SheetResizeContext.Provider>
              ) : (
                content
              )}
            </SheetExpansionContext.Provider>
          </Animated.View>
        </GestureDetector>
        <SnackbarSlot bottom={bottomPad + Spacing.two} />
      </GestureHandlerRootView>
    </Modal>
  )
}

const GRABBER_HEIGHT = 4
const GRABBER_GAP = Spacing.two + 2
const PANEL_TOP = Spacing.two + StyleSheet.hairlineWidth + GRABBER_HEIGHT + GRABBER_GAP

function sheetPadding(keyboard: number, bottomPad: number) {
  'worklet'
  return keyboard > 0 ? Math.max(bottomPad, keyboard + Spacing.two) : bottomPad
}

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
  active?: boolean
  offsetRef?: { readonly current: number }
}

export function SheetScrollable({ children, active = true, offsetRef }: SheetScrollableProps) {
  const binding = useContext(SheetScrollContext)
  const bound = binding && active ? binding : null
  useScrollOffset(bound?.ref ?? null, binding?.scrollY)
  // Inactive lists still need a detector so switching pages doesn't remount
  // them, and it keeps the sheet from stealing their scroll.
  const sheetPan = binding?.pan
  const isBound = bound !== null
  const gesture = useMemo(() => {
    const native = Gesture.Native()
    if (!sheetPan) return native
    return isBound
      ? native.simultaneousWithExternalGesture(sheetPan)
      : native.blocksExternalGesture(sheetPan)
  }, [isBound, sheetPan])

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
    <GestureDetector gesture={gesture}>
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
    borderTopLeftRadius: Shape.extraLarge,
    borderTopRightRadius: Shape.extraLarge,
    borderWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: 0,
    paddingTop: Spacing.two,
    overflow: 'hidden',
  },
  widePanel: {
    width: '100%',
    maxWidth: SHEET_MAX_WIDTH,
    alignSelf: 'center',
  },
  background: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  base: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  content: {
    flexGrow: 1,
    flexShrink: 1,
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
    width: 32,
    height: GRABBER_HEIGHT,
    borderRadius: 2,
    marginBottom: GRABBER_GAP,
    opacity: 0.4,
  },
})
