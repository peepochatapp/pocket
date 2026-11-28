import type { ViewStyle } from 'react-native'

import { Shape } from '@/constants/theme'

export const CONNECTED_GAP = 2

export function connectedCorners(
  index: number,
  count: number,
  outer: number = Shape.largeIncreased,
  inner: number = Shape.extraSmall,
): ViewStyle {
  const first = index === 0
  const last = index === count - 1
  return {
    borderTopLeftRadius: first ? outer : inner,
    borderTopRightRadius: first ? outer : inner,
    borderBottomLeftRadius: last ? outer : inner,
    borderBottomRightRadius: last ? outer : inner,
    overflow: 'hidden',
  }
}
