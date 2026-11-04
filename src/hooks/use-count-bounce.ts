import { useEffect, useRef } from 'react'
import {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated'

const POP = { duration: 110, easing: Easing.out(Easing.quad) }
const SETTLE = { damping: 12, stiffness: 320, mass: 0.6 }

/** Scale style that gives a badge a quick pop whenever its count goes up. */
export function useCountBounce(count: number) {
  const scale = useSharedValue(1)
  const previous = useRef(count)

  useEffect(() => {
    if (count > previous.current) {
      scale.set(withSequence(withTiming(1.3, POP), withSpring(1, SETTLE)))
    }
    previous.current = count
  }, [count, scale])

  return useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }))
}
