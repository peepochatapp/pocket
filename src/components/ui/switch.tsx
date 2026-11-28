import { Switch as NativeSwitch, View } from 'react-native'

import { useTheme } from '@/hooks/use-theme'
import { toggleHaptic } from '@/lib/ui/haptics'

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
  const handleChange = (next: boolean) => {
    toggleHaptic(next)
    onValueChange?.(next)
  }
  return (
    <View
      pointerEvents={interactive ? 'auto' : 'none'}
      importantForAccessibility={interactive ? 'auto' : 'no-hide-descendants'}
    >
      <NativeSwitch
        value={value}
        onValueChange={interactive ? handleChange : undefined}
        disabled={disabled}
        trackColor={{ false: colors.backgroundSelected, true: colors.primary }}
        thumbColor={value ? colors.primaryForeground : colors.textSecondary}
        accessibilityLabel={accessibilityLabel}
      />
    </View>
  )
}
