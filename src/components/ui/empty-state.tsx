import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native'

import { Button } from '@/components/ui/button'
import { ExpressiveShape } from '@/components/ui/expressive-shape'
import { Icon, type IconName } from '@/components/ui/icon'
import { Fonts, Spacing } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'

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
      <ExpressiveShape shape="cookie9" size={72} color={colors.primaryContainer}>
        <Icon name={icon} size={28} color={colors.onPrimaryContainer} />
      </ExpressiveShape>
      <View style={styles.text}>
        {title ? <Text style={[styles.title, { color: colors.text }]}>{title}</Text> : null}
        <Text style={[styles.message, { color: colors.textSecondary }]}>{message}</Text>
      </View>
      {action ? (
        <Button
          label={action.label}
          icon={action.icon}
          onPress={action.onPress}
          style={styles.action}
        />
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
  },
  text: {
    alignItems: 'center',
    gap: Spacing.one,
    maxWidth: 280,
  },
  title: {
    fontSize: 18,
    lineHeight: 24,
    fontFamily: Fonts.semiBold,
    textAlign: 'center',
  },
  message: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: Fonts.regular,
    textAlign: 'center',
  },
  action: {
    marginTop: Spacing.one,
  },
})
