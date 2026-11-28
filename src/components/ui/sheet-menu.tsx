import { Platform, Pressable, StyleSheet, Text, View } from 'react-native'

import { CONNECTED_GAP, connectedCorners } from '@/components/ui/connected-shape'
import { Icon, type IconName } from '@/components/ui/icon'
import { Fonts, Spacing } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'

export type SheetMenuItem = {
  key: string
  label: string
  icon: IconName
  destructive?: boolean
  onPress?: () => void
}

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
      {items.map((item, index) => {
        const color = item.destructive ? colors.destructive : colors.text
        return (
          <Pressable
            key={item.key}
            onPress={item.onPress ?? (() => onSelect?.(item.key))}
            accessibilityRole="button"
            android_ripple={{ color: colors.backgroundSelected }}
            style={({ pressed }) => [
              styles.item,
              connectedCorners(index, items.length),
              {
                backgroundColor:
                  pressed && Platform.OS !== 'android'
                    ? colors.backgroundSelected
                    : colors.backgroundElement,
              },
            ]}
          >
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
    paddingHorizontal: Spacing.three,
    gap: CONNECTED_GAP,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    minHeight: 56,
    paddingHorizontal: Spacing.three + 2,
  },
  label: {
    fontSize: 15,
    fontFamily: Fonts.medium,
  },
})
