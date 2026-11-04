import type { ReactNode } from 'react'
import { Pressable, StyleSheet } from 'react-native'

import { TOP_BAR_BUTTON_SIZE } from '@/components/chrome/constants'
import { Icon, type IconName } from '@/components/ui/icon'
import { useTheme } from '@/hooks/use-theme'

/**
 * The round, outlined button used in the top bar and in the headers of the
 * full-screen panels (settings, notifications, search). Pass `icon`, or
 * `children` for custom contents such as icons that animate between states.
 */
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
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: pressed ? colors.backgroundSelected : colors.chromeButton,
          borderColor: colors.chromeButtonBorder,
        },
      ]}>
      {icon ? <Icon name={icon} size={22} color={colors.text} /> : children}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  button: {
    width: TOP_BAR_BUTTON_SIZE,
    height: TOP_BAR_BUTTON_SIZE,
    borderRadius: TOP_BAR_BUTTON_SIZE / 2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
