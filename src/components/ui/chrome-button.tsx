import type { ReactNode } from 'react'
import { StyleSheet } from 'react-native'

import { TOP_BAR_BUTTON_SIZE } from '@/components/chrome/constants'
import { Icon, type IconName } from '@/components/ui/icon'
import { MorphPressable } from '@/components/ui/morph-pressable'
import { Shape } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'

export function ChromeButton({
  label,
  icon,
  onPress,
  children,
}: {
  label: string
  icon?: IconName
  onPress: () => void
  children?: ReactNode
}) {
  const colors = useTheme()
  return (
    <MorphPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={onPress}
      radius={TOP_BAR_BUTTON_SIZE / 2}
      pressedRadius={Shape.medium}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: pressed ? colors.backgroundSelected : colors.chromeButton,
          borderColor: colors.chromeButtonBorder,
        },
      ]}
    >
      {icon ? <Icon name={icon} size={22} color={colors.text} /> : children}
    </MorphPressable>
  )
}

const styles = StyleSheet.create({
  button: {
    width: TOP_BAR_BUTTON_SIZE,
    height: TOP_BAR_BUTTON_SIZE,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
})
