import { useEffect, useState, type ReactNode } from 'react'
import {
  Pressable,
  type GestureResponderEvent,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated'

import { Motion } from '@/constants/theme'

const AnimatedPressable = Animated.createAnimatedComponent(Pressable)

type PressState = { pressed: boolean }

export type MorphPressableProps = Omit<PressableProps, 'style' | 'children'> & {
  radius: number
  pressedRadius: number
  style?: StyleProp<ViewStyle> | ((state: PressState) => StyleProp<ViewStyle>)
  children?: ReactNode | ((state: PressState) => ReactNode)
}

export function MorphPressable({
  radius,
  pressedRadius,
  style,
  children,
  onPressIn,
  onPressOut,
  ...props
}: MorphPressableProps) {
  const [pressed, setPressed] = useState(false)
  const corner = useSharedValue(radius)
  const target = pressed ? pressedRadius : radius

  useEffect(() => {
    corner.set(withSpring(target, Motion.fastSpatial))
  }, [corner, target])

  const shapeStyle = useAnimatedStyle(() => ({ borderRadius: Math.max(0, corner.get()) }))
  const state = { pressed }

  return (
    <AnimatedPressable
      {...props}
      onPressIn={(event: GestureResponderEvent) => {
        setPressed(true)
        onPressIn?.(event)
      }}
      onPressOut={(event: GestureResponderEvent) => {
        setPressed(false)
        onPressOut?.(event)
      }}
      style={[typeof style === 'function' ? style(state) : style, shapeStyle]}
    >
      {typeof children === 'function' ? children(state) : children}
    </AnimatedPressable>
  )
}
