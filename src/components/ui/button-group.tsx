import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Animated, {
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated'

import { CONNECTED_GAP } from '@/components/ui/connected-shape'
import { Icon, type IconName } from '@/components/ui/icon'
import { Fonts, Motion, Shape, Spacing } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'
import { selectionHaptic } from '@/lib/ui/haptics'

export type ButtonGroupOption<T extends string> = { value: T; label: string; icon?: IconName }

const ROUND = 28

export function ConnectedButtonGroup<T extends string>({
  value,
  options,
  onChange,
  disabled = false,
}: {
  value: T
  options: readonly ButtonGroupOption<T>[]
  onChange: (value: T) => void
  disabled?: boolean
}) {
  return (
    <View accessibilityRole="radiogroup" style={[styles.group, disabled && styles.disabled]}>
      {options.map((option, index) => (
        <GroupItem
          key={option.value}
          option={option}
          selected={option.value === value}
          first={index === 0}
          last={index === options.length - 1}
          disabled={disabled}
          onSelect={() => onChange(option.value)}
        />
      ))}
    </View>
  )
}

function GroupItem<T extends string>({
  option,
  selected,
  first,
  last,
  disabled,
  onSelect,
}: {
  option: ButtonGroupOption<T>
  selected: boolean
  first: boolean
  last: boolean
  disabled: boolean
  onSelect: () => void
}) {
  const colors = useTheme()
  const [pressed, setPressed] = useState(false)
  const shape = useSharedValue(selected ? 1 : 0)
  const fill = useSharedValue(selected ? 1 : 0)
  const target = selected ? 1 : pressed ? 0.5 : 0

  useEffect(() => {
    shape.set(withSpring(target, Motion.fastSpatial))
  }, [shape, target])

  useEffect(() => {
    fill.set(withSpring(selected ? 1 : 0, Motion.effects))
  }, [fill, selected])

  const idle = pressed ? colors.backgroundSelected : colors.backgroundElement
  const active = colors.primary
  const animatedStyle = useAnimatedStyle(() => {
    const inner = interpolate(shape.get(), [0, 1], [Shape.small, ROUND])
    return {
      borderTopLeftRadius: first ? ROUND : inner,
      borderBottomLeftRadius: first ? ROUND : inner,
      borderTopRightRadius: last ? ROUND : inner,
      borderBottomRightRadius: last ? ROUND : inner,
      backgroundColor: interpolateColor(fill.get(), [0, 1], [idle, active]),
    }
  })

  const color = selected ? colors.primaryForeground : colors.text
  return (
    <Pressable
      disabled={disabled}
      onPress={() => {
        if (selected) return
        selectionHaptic()
        onSelect()
      }}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, disabled }}
      accessibilityLabel={option.label}
      style={styles.slot}
    >
      <Animated.View style={[styles.item, animatedStyle]}>
        {option.icon ? <Icon name={option.icon} size={20} color={color} /> : null}
        <Text style={[styles.label, { color }]} numberOfLines={1}>
          {option.label}
        </Text>
      </Animated.View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  group: {
    flexDirection: 'row',
    gap: CONNECTED_GAP,
  },
  disabled: {
    opacity: 0.45,
  },
  slot: {
    flex: 1,
  },
  item: {
    flexGrow: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.one,
  },
  label: {
    fontSize: 14,
    fontFamily: Fonts.medium,
  },
})
