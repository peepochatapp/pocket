import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native'

import { LoadingIndicator } from '@/components/ui/loading-indicator'
import { Icon, type IconName } from '@/components/ui/icon'
import { MorphPressable } from '@/components/ui/morph-pressable'
import { Skeleton } from '@/components/ui/skeleton'
import { Fonts, Radius, Shape, Spacing } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'

export function InfoTile({
  label,
  value,
  onPress,
  style,
}: {
  label: string
  value: string | null
  onPress?: () => void
  style?: StyleProp<ViewStyle>
}) {
  const colors = useTheme()
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'link' : undefined}
      style={({ pressed }) => [
        styles.tile,
        { backgroundColor: pressed ? colors.backgroundSelected : colors.backgroundElement },
        style,
      ]}
    >
      <Text style={[styles.tileLabel, { color: colors.textSecondary }]} numberOfLines={1}>
        {label}
      </Text>
      {value === null ? (
        <Skeleton style={styles.placeholder} />
      ) : (
        <Text
          style={[styles.tileValue, { color: colors.text }, onPress && styles.tileLink]}
          selectable={!onPress}
        >
          {value}
        </Text>
      )}
    </Pressable>
  )
}

export function CardButton({
  label,
  icon,
  onPress,
  destructive,
  trailing,
  pending,
  disabled,
  style,
}: {
  label: string
  icon: IconName
  onPress: () => void
  destructive?: boolean
  trailing?: IconName
  pending?: boolean
  disabled?: boolean
  style?: StyleProp<ViewStyle>
}) {
  const colors = useTheme()
  const tint = destructive ? colors.destructive : colors.text
  return (
    <MorphPressable
      onPress={onPress}
      disabled={disabled || pending}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || pending, busy: pending }}
      radius={Shape.large}
      pressedRadius={Shape.small}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: pressed ? colors.backgroundSelected : colors.backgroundElement,
          opacity: disabled ? 0.5 : 1,
        },
        style,
      ]}
    >
      {pending ? (
        <LoadingIndicator color={tint} size={22} accessible={false} />
      ) : (
        <Icon name={icon} size={22} color={tint} />
      )}
      <Text style={[styles.buttonLabel, { color: tint }]} numberOfLines={1}>
        {label}
      </Text>
      {trailing ? <Icon name={trailing} size={22} color={colors.textSecondary} /> : null}
    </MorphPressable>
  )
}

export function CircleButton({
  icon,
  label,
  onPress,
}: {
  icon: IconName
  label: string
  onPress: () => void
}) {
  const colors = useTheme()
  return (
    <MorphPressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      radius={24}
      pressedRadius={Shape.medium}
      style={({ pressed }) => [
        styles.circle,
        {
          backgroundColor: pressed ? colors.backgroundSelected : colors.backgroundElement,
          borderColor: colors.chromeButtonBorder,
        },
      ]}
    >
      <Icon name={icon} size={22} color={colors.text} />
    </MorphPressable>
  )
}

export function BackButton({ onPress }: { onPress: () => void }) {
  const colors = useTheme()
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Back"
      hitSlop={8}
      style={({ pressed }) => [
        styles.back,
        pressed && { backgroundColor: colors.backgroundElement },
      ]}
    >
      <Icon name="back" size={22} color={colors.text} />
    </Pressable>
  )
}

export function PageHeader({
  title,
  onBack,
  trailing,
}: {
  title: string
  onBack: () => void
  trailing?: ReactNode
}) {
  const colors = useTheme()
  return (
    <View style={styles.pageHeader}>
      <BackButton onPress={onBack} />
      <Text style={[styles.pageTitle, { color: colors.text }]} numberOfLines={1}>
        {title}
      </Text>
      {trailing}
    </View>
  )
}

export type CardStatus = { tone: 'success' | 'error' | 'info'; text: string }

export function StatusNote({ status }: { status: CardStatus }) {
  const colors = useTheme()
  const color =
    status.tone === 'error'
      ? colors.destructive
      : status.tone === 'success'
        ? colors.chatFirstMessage
        : colors.textSecondary
  return (
    <View
      style={[styles.status, { borderColor: color, backgroundColor: colors.backgroundElement }]}
    >
      <Text style={[styles.statusText, { color: colors.text }]}>{status.text}</Text>
    </View>
  )
}

export const CARD_PADDING = Spacing.four - 4

const styles = StyleSheet.create({
  tile: {
    borderRadius: Shape.large,
    paddingHorizontal: Spacing.three - 2,
    paddingVertical: Spacing.three - 4,
    gap: 4,
  },
  tileLabel: {
    fontSize: 14,
    fontFamily: Fonts.regular,
  },
  tileValue: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: Fonts.medium,
  },
  tileLink: {
    textDecorationLine: 'underline',
  },
  placeholder: {
    height: 16,
    marginVertical: 3,
    width: '70%',
    borderRadius: 4,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three - 4,
    minHeight: 56,
    paddingHorizontal: Spacing.three,
    overflow: 'hidden',
  },
  buttonLabel: {
    flex: 1,
    fontSize: 16,
    fontFamily: Fonts.medium,
  },
  circle: {
    width: 48,
    height: 48,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: CARD_PADDING - Spacing.two,
    paddingBottom: Spacing.two,
  },
  back: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageTitle: {
    flex: 1,
    fontSize: 17,
    fontFamily: Fonts.bold,
  },
  status: {
    borderLeftWidth: 3,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.three - 4,
    paddingVertical: Spacing.two + 2,
  },
  statusText: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: Fonts.regular,
  },
})
