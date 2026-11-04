import { useEffect, type ReactNode } from 'react'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import Animated, { FadeIn, FadeInLeft, FadeInRight, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Icon, type IconName } from '@/components/ui/icon'
import { Fonts, Radius, Spacing } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'

export type StepDirection = 1 | -1

/** Content slides in from the side it came from: forward from the right, back from the left. */
export function stepEntering(direction: StepDirection) {
  return (direction > 0 ? FadeInRight : FadeInLeft).duration(260)
}

/** Back button and how far along the steps are. Stays mounted while steps change. */
export function OnboardingHeader({
  onBack,
  progress,
  total,
}: {
  onBack: (() => void) | null
  progress: number
  total: number
}) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <Animated.View entering={FadeIn.duration(200)} style={[styles.header, { paddingTop: insets.top + Spacing.two }]}>
      <Pressable
        onPress={onBack ?? undefined}
        disabled={!onBack}
        accessibilityRole="button"
        accessibilityLabel="Back"
        hitSlop={4}
        style={({ pressed }) => [
          styles.back,
          {
            backgroundColor: pressed ? colors.backgroundSelected : colors.backgroundElement,
            borderColor: colors.chromeButtonBorder,
            opacity: onBack ? 1 : 0,
          },
        ]}>
        <Icon name="back" size={22} color={colors.text} />
      </Pressable>
      <View
        style={styles.progress}
        accessibilityRole="progressbar"
        accessibilityLabel={`Step ${progress} of ${total}`}>
        {Array.from({ length: total }, (_, index) => (
          <ProgressSegment key={index} filled={index < progress} />
        ))}
      </View>
      {/* Balances the back button so the bar sits centered. */}
      <View style={styles.back} />
    </Animated.View>
  )
}

function ProgressSegment({ filled }: { filled: boolean }) {
  const colors = useTheme()
  const fill = useSharedValue(filled ? 1 : 0)
  useEffect(() => {
    fill.value = withTiming(filled ? 1 : 0, { duration: 320 })
  }, [fill, filled])
  const fillStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: fill.value }] }))
  return (
    <View style={[styles.segment, { backgroundColor: colors.backgroundSelected }]}>
      <Animated.View
        style={[styles.segmentFill, { backgroundColor: colors.chatLink, transformOrigin: 'left' }, fillStyle]}
      />
    </View>
  )
}

/**
 * One onboarding step: title and description, then the step's own content,
 * with its actions on a tray pinned to the bottom like the app's sheets.
 * `fill` hands the body the remaining height (for lists) instead of scrolling it.
 */
export function StepLayout({
  direction,
  title,
  description,
  children,
  actions,
  fill = false,
}: {
  direction: StepDirection
  title: string
  description?: ReactNode
  children?: ReactNode
  actions: ReactNode
  fill?: boolean
}) {
  const colors = useTheme()
  const heading = (
    <View style={styles.heading}>
      <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
        {title}
      </Text>
      {description ? (
        <Text style={[styles.description, { color: colors.textSecondary }]}>{description}</Text>
      ) : null}
    </View>
  )

  return (
    <View style={styles.step}>
      <Animated.View entering={stepEntering(direction)} style={styles.step}>
        {fill ? (
          <View style={styles.step}>
            <View style={styles.fillHeading}>{heading}</View>
            <View style={styles.fillBody}>{children}</View>
          </View>
        ) : (
          <ScrollView
            style={styles.step}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled">
            {heading}
            {children ? <View style={styles.body}>{children}</View> : null}
          </ScrollView>
        )}
      </Animated.View>
      <ActionTray>{actions}</ActionTray>
    </View>
  )
}

/** Tinted tray for a screen's actions, running through the bottom safe area. */
export function ActionTray({ children }: { children: ReactNode }) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <View
      style={[
        styles.tray,
        {
          backgroundColor: colors.tray,
          borderTopColor: colors.inputBorder,
          paddingBottom: insets.bottom + Spacing.three,
        },
      ]}>
      {children}
    </View>
  )
}

/** The one main action on a screen, in the app's purple shine. */
export function PrimaryButton({
  label,
  onPress,
  busy = false,
  disabled = false,
}: {
  label: string
  onPress: () => void
  busy?: boolean
  disabled?: boolean
}) {
  const colors = useTheme()
  const inactive = busy || disabled
  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: inactive, busy }}
      style={({ pressed }) => [
        styles.primary,
        {
          backgroundColor: colors.shineBase,
          borderColor: colors.shine,
          experimental_backgroundImage: `linear-gradient(to bottom, ${colors.shineBase}, ${colors.shine}, ${colors.shineBase})`,
          opacity: disabled ? 0.45 : pressed || busy ? 0.8 : 1,
        },
      ]}>
      {busy ? (
        <ActivityIndicator color={colors.primaryForeground} />
      ) : (
        <Text style={[styles.primaryLabel, { color: colors.primaryForeground }]}>{label}</Text>
      )}
    </Pressable>
  )
}

/** A quieter alternative, in the app's tile-button style. */
export function SecondaryButton({
  label,
  icon,
  onPress,
  busy = false,
  disabled = false,
}: {
  label: string
  icon?: IconName
  onPress: () => void
  busy?: boolean
  disabled?: boolean
}) {
  const colors = useTheme()
  return (
    <Pressable
      onPress={onPress}
      disabled={busy || disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: busy || disabled, busy }}
      android_ripple={{ color: colors.backgroundSelected }}
      style={({ pressed }) => [
        styles.secondary,
        {
          backgroundColor: pressed ? colors.backgroundSelected : colors.backgroundElement,
          opacity: disabled ? 0.5 : 1,
        },
      ]}>
      {busy ? (
        <ActivityIndicator size="small" color={colors.text} />
      ) : icon ? (
        <Icon name={icon} size={20} color={colors.text} />
      ) : null}
      <Text style={[styles.secondaryLabel, { color: colors.text }]}>{label}</Text>
    </Pressable>
  )
}

/** Small print under the actions. Errors use the destructive color. */
export function TrayNote({ children, error = false }: { children: ReactNode; error?: boolean }) {
  const colors = useTheme()
  return (
    <Text
      style={[styles.note, { color: error ? colors.destructive : colors.textSecondary }]}
      accessibilityLiveRegion={error ? 'polite' : 'none'}>
      {children}
    </Text>
  )
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
  },
  back: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  progress: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
  },
  segment: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  segmentFill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 2,
  },
  step: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.four,
    paddingBottom: Spacing.four,
  },
  heading: {
    gap: Spacing.two,
  },
  title: {
    fontSize: 30,
    lineHeight: 34,
    fontFamily: Fonts.extraBold,
    letterSpacing: -0.7,
  },
  description: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: Fonts.regular,
    maxWidth: 360,
  },
  body: {
    marginTop: Spacing.four,
  },
  fillHeading: {
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.four,
  },
  fillBody: {
    flex: 1,
    marginTop: Spacing.three + 4,
  },
  tray: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.four - 4,
    paddingTop: Spacing.three,
    gap: Spacing.three - 4,
  },
  primary: {
    borderWidth: 1,
    overflow: 'hidden',
    borderRadius: Radius.lg,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
  },
  primaryLabel: {
    fontSize: 16,
    fontFamily: Fonts.bold,
  },
  secondary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    minHeight: 48,
    borderRadius: Radius.lg,
    paddingHorizontal: Spacing.four,
    overflow: 'hidden',
  },
  secondaryLabel: {
    fontSize: 15,
    fontFamily: Fonts.semiBold,
  },
  note: {
    fontSize: 12,
    lineHeight: 17,
    fontFamily: Fonts.regular,
    textAlign: 'center',
    paddingHorizontal: Spacing.two,
  },
})
