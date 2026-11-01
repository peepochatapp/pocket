import { useEffect, useRef } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'

import { Icon } from '@/components/ui/icon'
import { Fonts, Radius, Spacing, type ThemeColors } from '@/constants/theme'
import type { ComposerNotice } from '@/lib/chat/chat-store'

// Same as Peepochat.
const AUTO_DISMISS_MS = 5_000

/** The oldest pending notice about a send; dismisses itself after a few seconds. */
export function ComposerNoticeBanner({
  notice,
  queued,
  colors,
  onDismiss,
}: {
  notice: ComposerNotice
  /** How many notices are waiting, including this one. */
  queued: number
  colors: ThemeColors
  onDismiss: (id: string) => void
}) {
  const onDismissRef = useRef(onDismiss)
  useEffect(() => {
    onDismissRef.current = onDismiss
  })

  useEffect(() => {
    const timer = setTimeout(() => onDismissRef.current(notice.id), AUTO_DISMISS_MS)
    return () => clearTimeout(timer)
  }, [notice.id, notice.message])

  return (
    <Animated.View
      entering={FadeIn.duration(150)}
      exiting={FadeOut.duration(150)}
      accessibilityLiveRegion="polite"
      style={[styles.banner, { backgroundColor: colors.backgroundElement, borderColor: colors.chromeButtonBorder }]}>
      <Icon name="info" size={16} color={colors.textSecondary} />
      <Text style={[styles.text, { color: colors.text }]}>{notice.message}</Text>
      {queued > 1 ? (
        <View style={[styles.count, { backgroundColor: colors.backgroundSelected }]}>
          <Text style={[styles.countText, { color: colors.textSecondary }]}>{queued}</Text>
        </View>
      ) : null}
      <Pressable
        onPress={() => onDismiss(notice.id)}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="Dismiss notice">
        <Icon name="close" size={16} color={colors.textSecondary} />
      </Pressable>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three - 4,
    paddingVertical: Spacing.two,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  text: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    fontFamily: Fonts.regular,
  },
  count: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: {
    fontSize: 11,
    fontFamily: Fonts.semiBold,
  },
})
