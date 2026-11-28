import { StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native'

import { Icon, type IconName } from '@/components/ui/icon'
import { LoadingIndicator } from '@/components/ui/loading-indicator'
import { MorphPressable } from '@/components/ui/morph-pressable'
import { Fonts, Shape, ShineBorderWidth, Spacing, type ThemeColors } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'

export type ButtonVariant = 'filled' | 'tonal' | 'neutral' | 'text'
export type ButtonSize = 'small' | 'medium' | 'large'

const SIZES = {
  small: { height: 40, pressed: Shape.small, font: 14, icon: 18, padding: Spacing.three },
  medium: { height: 48, pressed: Shape.medium, font: 15, icon: 20, padding: Spacing.four - 4 },
  large: { height: 56, pressed: Shape.large, font: 16, icon: 22, padding: Spacing.four },
} as const

function palette(colors: ThemeColors, variant: ButtonVariant, destructive: boolean) {
  if (destructive) {
    switch (variant) {
      case 'filled':
        return { background: colors.destructive, pressed: colors.destructive, content: '#FFFFFF' }
      case 'text':
        return {
          background: 'transparent',
          pressed: colors.backgroundElement,
          content: colors.destructive,
        }
      default:
        return {
          background: colors.backgroundElement,
          pressed: colors.backgroundSelected,
          content: colors.destructive,
        }
    }
  }
  switch (variant) {
    case 'filled':
      return {
        background: colors.shineBase,
        pressed: colors.shineBase,
        content: colors.primaryForeground,
      }
    case 'tonal':
      return {
        background: colors.primaryContainer,
        pressed: colors.primaryContainer,
        content: colors.onPrimaryContainer,
      }
    case 'neutral':
      return {
        background: colors.backgroundElement,
        pressed: colors.backgroundSelected,
        content: colors.text,
      }
    case 'text':
      return {
        background: 'transparent',
        pressed: colors.backgroundElement,
        content: colors.chatLink,
      }
  }
}

export function Button({
  label,
  icon,
  onPress,
  variant = 'filled',
  size = 'medium',
  destructive = false,
  busy = false,
  disabled = false,
  accessibilityLabel,
  accessibilityHint,
  style,
}: {
  label: string
  icon?: IconName
  onPress: () => void
  variant?: ButtonVariant
  size?: ButtonSize
  destructive?: boolean
  busy?: boolean
  disabled?: boolean
  accessibilityLabel?: string
  accessibilityHint?: string
  style?: StyleProp<ViewStyle>
}) {
  const colors = useTheme()
  const metrics = SIZES[size]
  const tone = palette(colors, variant, destructive)
  const inactive = busy || disabled
  const shine = variant === 'filled' && !destructive
  return (
    <MorphPressable
      onPress={onPress}
      disabled={inactive}
      radius={metrics.height / 2}
      pressedRadius={metrics.pressed}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy }}
      style={({ pressed }) => [
        styles.button,
        {
          minHeight: metrics.height,
          paddingHorizontal: metrics.padding,
          backgroundColor: pressed ? tone.pressed : tone.background,
          opacity: disabled ? 0.45 : 1,
        },
        shine && {
          borderColor: colors.shine,
          borderWidth: ShineBorderWidth,
          experimental_backgroundImage: `linear-gradient(to bottom, ${colors.shineBase}, ${colors.shine}, ${colors.shineBase})`,
        },
        pressed && (variant === 'filled' || variant === 'tonal') && styles.pressedFill,
        style,
      ]}
    >
      {busy ? (
        <LoadingIndicator color={tone.content} size={metrics.icon + 4} accessible={false} />
      ) : icon ? (
        <Icon name={icon} size={metrics.icon} color={tone.content} />
      ) : null}
      <Text
        style={[
          styles.label,
          { color: tone.content, fontSize: metrics.font },
          shine && styles.shineLabel,
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </MorphPressable>
  )
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    overflow: 'hidden',
  },
  pressedFill: {
    opacity: 0.88,
  },
  label: {
    flexShrink: 1,
    fontFamily: Fonts.semiBold,
  },
  shineLabel: {
    fontFamily: Fonts.bold,
  },
})
