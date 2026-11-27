import { LoadingIndicator as ComposeLoadingIndicator } from '@expo/ui/jetpack-compose'
import { size as sizeModifier } from '@expo/ui/jetpack-compose/modifiers'
import { useMemo } from 'react'
import { View } from 'react-native'

import { MaterialHost } from '@/components/ui/material-host'

import type { LoadingIndicatorProps } from './loading-indicator'

export type { LoadingIndicatorProps }

export function LoadingIndicator({ color, size = 24 }: LoadingIndicatorProps) {
  const modifiers = useMemo(() => [sizeModifier(size, size)], [size])
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading"
      style={{ width: size, height: size }}
    >
      <MaterialHost style={{ width: size, height: size }}>
        <ComposeLoadingIndicator color={color} modifiers={modifiers} />
      </MaterialHost>
    </View>
  )
}
