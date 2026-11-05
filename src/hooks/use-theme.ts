import { useSyncExternalStore } from 'react'

import { Colors, type ThemeColors } from '@/constants/theme'
import { useColorScheme } from '@/hooks/use-color-scheme'
import { getDynamicThemes, subscribeDynamicColors } from '@/lib/theme/dynamic-colors'

export function useResolvedScheme(): 'light' | 'dark' {
  return useColorScheme() === 'light' ? 'light' : 'dark'
}

export function useTheme(): ThemeColors {
  const scheme = useResolvedScheme()
  const dynamic = useSyncExternalStore(subscribeDynamicColors, getDynamicThemes, getDynamicThemes)
  return (dynamic ?? Colors)[scheme]
}
