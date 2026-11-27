import { Host, type HostProps, type MaterialColors } from '@expo/ui/jetpack-compose'
import { useMemo } from 'react'

import type { ThemeColors } from '@/constants/theme'
import { useResolvedScheme, useTheme } from '@/hooks/use-theme'

type Role = keyof MaterialColors

function materialRoles(colors: ThemeColors): Partial<Record<Role, string>> {
  return {
    primary: colors.primary,
    onPrimary: colors.primaryForeground,
    primaryContainer: colors.primaryContainer,
    onPrimaryContainer: colors.onPrimaryContainer,
    inversePrimary: colors.inversePrimary,
    secondaryContainer: colors.secondaryContainer,
    onSecondaryContainer: colors.onSecondaryContainer,
    background: colors.background,
    onBackground: colors.text,
    surface: colors.background,
    onSurface: colors.text,
    onSurfaceVariant: colors.textSecondary,
    surfaceContainerLow: colors.backgroundElement,
    surfaceContainer: colors.backgroundElement,
    surfaceContainerHigh: colors.backgroundSelected,
    surfaceContainerHighest: colors.backgroundSelected,
    inverseSurface: colors.inverseSurface,
    inverseOnSurface: colors.inverseOnSurface,
    outline: colors.textSecondary,
    outlineVariant: colors.inputBorder,
    error: colors.destructive,
  }
}

export function MaterialHost({ children, ...props }: Omit<HostProps, 'colorScheme'>) {
  const colors = useTheme()
  const scheme = useResolvedScheme()
  const overrides = useMemo(() => materialRoles(colors) as Partial<MaterialColors>, [colors])
  return (
    <Host colorScheme={scheme} colorOverrides={overrides} {...props}>
      {children}
    </Host>
  )
}
