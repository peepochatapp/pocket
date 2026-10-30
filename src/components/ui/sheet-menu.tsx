import { Pressable, StyleSheet, Text, View } from 'react-native'

import { Icon, type IconName } from '@/components/ui/icon'
import { Fonts, Radius, Spacing } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'

export type SheetMenuItem = {
  key: string
  label: string
  icon: IconName
  destructive?: boolean
  /** Falls back to the menu's onSelect when omitted. */
  onPress?: () => void
}

/** A list of tappable rows for use inside a Sheet. */
export function SheetMenu({
  items,
  onSelect,
}: {
  items: SheetMenuItem[]
  onSelect?: (key: string) => void
}) {
  const colors = useTheme()
  return (
    <View style={styles.list}>
      {items.map((item) => {
        const color = item.destructive ? colors.destructive : colors.text
        return (
          <Pressable
            key={item.key}
            onPress={item.onPress ?? (() => onSelect?.(item.key))}
            accessibilityRole="button"
            android_ripple={{ color: colors.backgroundSelected }}
            style={({ pressed }) => [
              styles.item,
              pressed && { backgroundColor: colors.backgroundElement },
            ]}>
            <Icon name={item.icon} size={20} color={color} />
            <Text style={[styles.label, { color }]}>{item.label}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  list: {
    paddingHorizontal: Spacing.two,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    minHeight: 50,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.md,
  },
  label: {
    fontSize: 15,
    fontFamily: Fonts.medium,
  },
})
