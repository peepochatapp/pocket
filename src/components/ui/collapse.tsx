import { useEffect, useState, type ReactNode } from 'react'
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

const OPEN = { duration: 200, easing: Easing.out(Easing.cubic) }
const CLOSE = { duration: 160, easing: Easing.in(Easing.cubic) }
/** Effectively no limit, once fully open. */
const UNBOUNDED = 10_000

/**
 * Grows open and shrinks closed instead of popping in and out, so the views
 * around it slide rather than jump. Keeps showing its last children while it
 * closes. While open, it follows its content's height without animating.
 */
export function Collapse({
  open,
  spacing = 0,
  children,
}: {
  open: boolean
  /** Space below the content, collapsed along with it. */
  spacing?: number
  children: ReactNode
}) {
  const [kept, setKept] = useState<ReactNode>(open ? children : null)
  const [mounted, setMounted] = useState(open)
  // Remember the last open content so it can be shown while closing.
  if (open && kept !== children) setKept(children)
  if (open && !mounted) setMounted(true)

  const progress = useSharedValue(open ? 1 : 0)
  const height = useSharedValue(0)

  useEffect(() => {
    if (open) {
      progress.set(withTiming(1, OPEN))
      return
    }
    progress.set(
      withTiming(0, CLOSE, (finished) => {
        if (finished) scheduleOnRN(setMounted, false)
      })
    )
  }, [open, progress])

  const style = useAnimatedStyle(() => {
    const p = progress.get()
    return { maxHeight: p >= 1 ? UNBOUNDED : p * height.get(), opacity: p }
  })

  if (!mounted) return null

  const handleLayout = (event: LayoutChangeEvent) => height.set(event.nativeEvent.layout.height)

  return (
    <Animated.View style={[styles.clip, style]} pointerEvents={open ? 'auto' : 'none'}>
      <View onLayout={handleLayout} style={{ paddingBottom: spacing }}>
        {open ? children : kept}
      </View>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  clip: {
    overflow: 'hidden',
  },
})
