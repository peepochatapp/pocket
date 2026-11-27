import { Switch as ComposeSwitch } from '@expo/ui/jetpack-compose'
import { useMemo } from 'react'
import { View } from 'react-native'

import { MaterialHost } from '@/components/ui/material-host'
import { useTheme } from '@/hooks/use-theme'

import type { SwitchProps } from './switch'

export type { SwitchProps }

export function Switch({
  value,
  onValueChange,
  disabled = false,
  accessibilityLabel,
}: SwitchProps) {
  const colors = useTheme()
  const switchColors = useMemo(() => {
    const on = {
      thumb: colors.primaryForeground,
      track: colors.primary,
      border: colors.primary,
    }
    const off = {
      thumb: colors.textSecondary,
      track: colors.backgroundSelected,
      border: colors.textSecondary,
    }
    return {
      checkedThumbColor: on.thumb,
      checkedTrackColor: on.track,
      checkedBorderColor: on.border,
      uncheckedThumbColor: off.thumb,
      uncheckedTrackColor: off.track,
      uncheckedBorderColor: off.border,
      disabledCheckedThumbColor: on.thumb,
      disabledCheckedTrackColor: on.track,
      disabledCheckedBorderColor: on.border,
      disabledUncheckedThumbColor: off.thumb,
      disabledUncheckedTrackColor: off.track,
      disabledUncheckedBorderColor: off.border,
    }
  }, [colors])
  const interactive = onValueChange !== undefined
  return (
    <View
      accessible={interactive}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value, disabled }}
      accessibilityActions={interactive ? [{ name: 'activate' }] : undefined}
      onAccessibilityAction={() => {
        if (!disabled) onValueChange?.(!value)
      }}
      pointerEvents={interactive ? 'auto' : 'none'}
      importantForAccessibility={interactive ? 'yes' : 'no-hide-descendants'}
    >
      <View importantForAccessibility="no-hide-descendants">
        <MaterialHost matchContents>
          <ComposeSwitch
            value={value}
            enabled={!disabled}
            onCheckedChange={onValueChange}
            colors={switchColors}
          />
        </MaterialHost>
      </View>
    </View>
  )
}
