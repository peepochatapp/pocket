import { ActivityIndicator } from 'react-native'

export type LoadingIndicatorProps = {
  color: string
  size?: number
  accessible?: boolean
}

export function LoadingIndicator({ color, size = 24, accessible = true }: LoadingIndicatorProps) {
  return (
    <ActivityIndicator
      color={color}
      size={size >= 36 ? 'large' : 'small'}
      accessible={accessible}
      accessibilityElementsHidden={!accessible}
      importantForAccessibility={accessible ? 'auto' : 'no-hide-descendants'}
    />
  )
}
