import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native'

import { Icon, type IconName } from '@/components/ui/icon'
import { Fonts, PressedOpacity, Radius, Spacing } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'

/**
 * What a list or screen shows when it has nothing in it: an icon in a circle,
 * an optional title, a short message, and an optional button.
 */
export function EmptyState({
  icon,
  title,
  message,
  action,
  style,
}: {
  icon: IconName
  title?: string
  message: string
  action?: { label: string; icon?: IconName; onPress: () => void }
  style?: StyleProp<ViewStyle>
}) {
  const colors = useTheme()
  return (
    <View style={[styles.root, style]} pointerEvents={action ? 'box-none' : 'none'}>
      <View style={[styles.icon, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
        <Icon name={icon} size={20} color={colors.textSecondary} />
      </View>
      <View style={styles.text}>
        {title ? <Text style={[styles.title, { color: colors.text }]}>{title}</Text> : null}
        <Text style={[styles.message, { color: colors.textSecondary }]}>{message}</Text>
      </View>
      {action ? (
        <Pressable
          onPress={action.onPress}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.action,
            { backgroundColor: colors.primary, opacity: pressed ? PressedOpacity.filled : 1 },
          ]}>
          {action.icon ? <Icon name={action.icon} size={18} color={colors.primaryForeground} /> : null}
          <Text style={[styles.actionLabel, { color: colors.primaryForeground }]}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three - 4,
    padding: Spacing.four,
  },
  icon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    alignItems: 'center',
    gap: 2,
    maxWidth: 280,
  },
  title: {
    fontSize: 15,
    lineHeight: 20,
    fontFamily: Fonts.medium,
    textAlign: 'center',
  },
  message: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: Fonts.regular,
    textAlign: 'center',
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    height: 44,
    marginTop: Spacing.one,
    paddingHorizontal: Spacing.three + 2,
    borderRadius: Radius.md,
  },
  actionLabel: {
    fontSize: 15,
    fontFamily: Fonts.semiBold,
  },
})
