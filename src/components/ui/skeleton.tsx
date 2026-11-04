import { useEffect } from 'react'
import { type StyleProp, type ViewStyle } from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'

import { usePerformance } from '@/context/performance-context'
import { useTheme } from '@/hooks/use-theme'

const PULSE = { duration: 800, easing: Easing.inOut(Easing.quad) }

/** A placeholder block that gently pulses while its content loads. Stays still with reduced motion. */
export function Skeleton({ style }: { style?: StyleProp<ViewStyle> }) {
  const colors = useTheme()
  const { reduceMotion } = usePerformance()
  const opacity = useSharedValue(1)

  useEffect(() => {
    opacity.set(reduceMotion ? 1 : withRepeat(withTiming(0.45, PULSE), -1, true))
  }, [opacity, reduceMotion])

  const pulse = useAnimatedStyle(() => ({ opacity: opacity.get() }))

  return <Animated.View style={[{ backgroundColor: colors.backgroundSelected }, style, pulse]} />
}
