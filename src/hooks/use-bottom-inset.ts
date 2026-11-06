import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Spacing } from '@/constants/theme'

const BUTTON_NAVIGATION_MIN_INSET = 32

export function useBottomInset() {
  const { bottom } = useSafeAreaInsets()
  return bottom >= BUTTON_NAVIGATION_MIN_INSET ? bottom + Spacing.two : bottom
}
