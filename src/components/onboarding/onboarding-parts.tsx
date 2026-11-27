import { useEffect, type ReactNode } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import Animated, {
  FadeIn,
  FadeInLeft,
  FadeInRight,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Button } from '@/components/ui/button'
import { Icon, type IconName } from '@/components/ui/icon'
import { MorphPressable } from '@/components/ui/morph-pressable'
import { Fonts, Shape, Spacing } from '@/constants/theme'
import { useBottomInset } from '@/hooks/use-bottom-inset'
import { useTheme } from '@/hooks/use-theme'

export type StepDirection = 1 | -1

export const ONBOARDING_CONTENT_MAX_WIDTH = 560
const TRAY_PADDING = Spacing.four - 4

export function stepEntering(direction: StepDirection) {
  return (direction > 0 ? FadeInRight : FadeInLeft).duration(260)
}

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
    <Animated.View
      entering={FadeIn.duration(200)}
      style={[styles.header, styles.constrained, { paddingTop: insets.top + Spacing.two }]}
    >
      <MorphPressable
        onPress={onBack ?? undefined}
        disabled={!onBack}
        accessibilityRole="button"
        accessibilityLabel="Back"
        hitSlop={4}
        radius={22}
        pressedRadius={Shape.medium}
        style={({ pressed }) => [
          styles.back,
          {
            backgroundColor: pressed ? colors.backgroundSelected : colors.backgroundElement,
            borderColor: colors.chromeButtonBorder,
            opacity: onBack ? 1 : 0,
          },
        ]}
      >
        <Icon name="back" size={22} color={colors.text} />
      </MorphPressable>
      <View
        style={styles.progress}
        accessibilityRole="progressbar"
        accessibilityLabel={`Step ${progress} of ${total}`}
      >
        {Array.from({ length: total }, (_, index) => (
          <ProgressSegment key={index} filled={index < progress} />
        ))}
      </View>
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
        style={[
          styles.segmentFill,
          { backgroundColor: colors.chatLink, transformOrigin: 'left' },
          fillStyle,
        ]}
      />
    </View>
  )
}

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
          <View style={[styles.step, styles.constrained]}>
            <View style={styles.fillHeading}>{heading}</View>
            <View style={styles.fillBody}>{children}</View>
          </View>
        ) : (
          <ScrollView
            style={styles.step}
            contentContainerStyle={[styles.scrollContent, styles.constrained]}
            keyboardShouldPersistTaps="handled"
          >
            {heading}
            {children ? <View style={styles.body}>{children}</View> : null}
          </ScrollView>
        )}
      </Animated.View>
      <ActionTray>{actions}</ActionTray>
    </View>
  )
}

export function ActionTray({ children }: { children: ReactNode }) {
  const colors = useTheme()
  const bottomInset = useBottomInset()
  return (
    <View
      style={[
        styles.tray,
        {
          backgroundColor: colors.tray,
          borderTopColor: colors.inputBorder,
          paddingBottom: bottomInset + Spacing.three,
        },
      ]}
    >
      <View style={styles.trayContent}>{children}</View>
    </View>
  )
}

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
  return <Button label={label} onPress={onPress} busy={busy} disabled={disabled} size="large" />
}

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
  return (
    <Button
      label={label}
      icon={icon}
      onPress={onPress}
      busy={busy}
      disabled={disabled}
      variant="tonal"
    />
  )
}

export function TrayNote({ children, error = false }: { children: ReactNode; error?: boolean }) {
  const colors = useTheme()
  return (
    <Text
      style={[styles.note, { color: error ? colors.destructive : colors.textSecondary }]}
      accessibilityLiveRegion={error ? 'polite' : 'none'}
    >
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
  constrained: {
    width: '100%',
    maxWidth: ONBOARDING_CONTENT_MAX_WIDTH,
    alignSelf: 'center',
  },
  tray: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: TRAY_PADDING,
    paddingTop: Spacing.three,
  },
  trayContent: {
    width: '100%',
    maxWidth: ONBOARDING_CONTENT_MAX_WIDTH - TRAY_PADDING * 2,
    alignSelf: 'center',
    gap: Spacing.three - 4,
  },
  note: {
    fontSize: 12,
    lineHeight: 17,
    fontFamily: Fonts.regular,
    textAlign: 'center',
    paddingHorizontal: Spacing.two,
  },
})
