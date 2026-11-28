import { LoadingIndicator as ComposeLoadingIndicator } from '@expo/ui/jetpack-compose'
import { size as sizeModifier } from '@expo/ui/jetpack-compose/modifiers'
import { useMemo } from 'react'
import { View } from 'react-native'

import { MaterialHost } from '@/components/ui/material-host'

import type { LoadingIndicatorProps } from './loading-indicator'

export type { LoadingIndicatorProps }

export function LoadingIndicator({ color, size = 24, accessible = true }: LoadingIndicatorProps) {
  const modifiers = useMemo(() => [sizeModifier(size, size)], [size])
  return (
    <View
      accessible={accessible}
      accessibilityRole={accessible ? 'progressbar' : undefined}
      accessibilityLabel={accessible ? 'Loading' : undefined}
      importantForAccessibility={accessible ? 'yes' : 'no-hide-descendants'}
      style={{ width: size, height: size }}
    >
      <MaterialHost style={{ width: size, height: size }}>
        <ComposeLoadingIndicator color={color} modifiers={modifiers} />
      </MaterialHost>
    </View>
  )
}
