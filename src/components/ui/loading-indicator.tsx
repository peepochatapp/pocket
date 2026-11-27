import { ActivityIndicator } from 'react-native'

export type LoadingIndicatorProps = {
  color: string
  size?: number
}

export function LoadingIndicator({ color, size = 24 }: LoadingIndicatorProps) {
  return <ActivityIndicator color={color} size={size >= 36 ? 'large' : 'small'} />
}
