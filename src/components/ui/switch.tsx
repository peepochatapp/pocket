import { Switch as NativeSwitch, View } from 'react-native'

import { useTheme } from '@/hooks/use-theme'

export type SwitchProps = {
  value: boolean
  disabled?: boolean
} & (
  | { onValueChange: (value: boolean) => void; accessibilityLabel: string }
  | { onValueChange?: undefined; accessibilityLabel?: undefined }
)

export function Switch({
  value,
  onValueChange,
  disabled = false,
  accessibilityLabel,
}: SwitchProps) {
  const colors = useTheme()
  const interactive = onValueChange !== undefined
  return (
    <View
      pointerEvents={interactive ? 'auto' : 'none'}
      importantForAccessibility={interactive ? 'auto' : 'no-hide-descendants'}
    >
      <NativeSwitch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: colors.backgroundSelected, true: colors.primary }}
        thumbColor={value ? colors.primaryForeground : colors.textSecondary}
        accessibilityLabel={accessibilityLabel}
      />
    </View>
  )
}
