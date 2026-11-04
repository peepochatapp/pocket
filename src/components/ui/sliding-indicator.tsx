import { useEffect, useState } from 'react'
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'

const SLIDE = { duration: 240, easing: Easing.out(Easing.cubic) }

/**
 * The highlight behind the selected option of a row of equal-width options
 * (segmented pickers, tabs), sliding to the new one when the choice changes.
 * Render it as the first child of the row; `padding` and `gap` must match the
 * row's own.
 */
export function SlidingIndicator({
  count,
  index,
  padding,
  gap,
  radius,
  color,
}: {
  count: number
  /** -1 hides it. */
  index: number
  padding: number
  gap: number
  radius: number
  color: string
}) {
  const [width, setWidth] = useState(0)
  const x = useSharedValue(0)
  const segment = segmentWidth(width, count, padding, gap)
  const target = offsetOf(index, segment, padding, gap)

  // Later changes slide; the first position is set in handleLayout, unanimated.
  useEffect(() => {
    if (segment > 0) x.set(withTiming(target, SLIDE))
  }, [segment, target, x])

  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }))

  const handleLayout = (event: LayoutChangeEvent) => {
    const next = event.nativeEvent.layout.width
    if (width === 0) x.set(offsetOf(index, segmentWidth(next, count, padding, gap), padding, gap))
    setWidth(next)
  }

  return (
    <View style={StyleSheet.absoluteFill} onLayout={handleLayout} pointerEvents="none">
      {segment > 0 && index >= 0 ? (
        <Animated.View
          style={[
            styles.indicator,
            { top: padding, bottom: padding, width: segment, borderRadius: radius, backgroundColor: color },
            style,
          ]}
        />
      ) : null}
    </View>
  )
}

function segmentWidth(width: number, count: number, padding: number, gap: number) {
  return count > 0 ? (width - padding * 2 - gap * (count - 1)) / count : 0
}

function offsetOf(index: number, segment: number, padding: number, gap: number) {
  return padding + Math.max(0, index) * (segment + gap)
}

const styles = StyleSheet.create({
  indicator: {
    position: 'absolute',
    left: 0,
  },
})
