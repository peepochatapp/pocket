import { useState, type ReactNode } from 'react'
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
  type ViewStyle,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Icon, type IconName } from '@/components/ui/icon'
import { ModalContent } from '@/components/ui/modal-content'
import { Fonts, Shape, Spacing, type ThemeColors } from '@/constants/theme'
import { usePerformance } from '@/context/performance-context'
import { useTheme } from '@/hooks/use-theme'
import { toggleHaptic } from '@/lib/ui/haptics'

export type MenuAnchor = { x: number; y: number; width: number; height: number }

export const POPOVER_MENU_WIDTH = 216
export const POPOVER_MENU_RADIUS = Shape.large

export function popoverMenuSurface(colors: ThemeColors) {
  return colors.backgroundElement
}

export function PopoverMenu({
  position,
  measured,
  width = POPOVER_MENU_WIDTH,
  onLayout,
  onClose,
  children,
}: {
  position: Pick<ViewStyle, 'top' | 'left'>
  measured: boolean
  width?: number
  onLayout: (event: LayoutChangeEvent) => void
  onClose: () => void
  children: ReactNode
}) {
  const colors = useTheme()
  const { reduceMotion } = usePerformance()
  return (
    <Modal
      visible
      transparent
      animationType={reduceMotion ? 'none' : 'fade'}
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <ModalContent>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel="Close menu"
        />
        <View
          onLayout={onLayout}
          accessibilityRole="menu"
          style={[
            styles.menu,
            position,
            {
              width,
              backgroundColor: popoverMenuSurface(colors),
              opacity: measured ? 1 : 0,
            },
          ]}
        >
          {children}
        </View>
      </ModalContent>
    </Modal>
  )
}

export function PopoverMenuRow({
  icon,
  label,
  destructive = false,
  disabled = false,
  submenu = false,
  onPress,
}: {
  icon: IconName
  label: string
  destructive?: boolean
  disabled?: boolean
  submenu?: boolean
  onPress: () => void
}) {
  const colors = useTheme()
  const color = destructive ? colors.destructive : colors.text
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="menuitem"
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.row,
        pressed && { backgroundColor: colors.backgroundSelected },
        disabled && styles.disabled,
      ]}
    >
      <Icon name={icon} size={20} color={color} />
      <Text style={[styles.label, submenu && styles.grow, { color }]} numberOfLines={1}>
        {label}
      </Text>
      {submenu ? <Icon name="chevronRight" size={18} color={colors.textSecondary} /> : null}
    </Pressable>
  )
}

export function PopoverMenuCheckRow({
  label,
  checked,
  disabled = false,
  onPress,
}: {
  label: string
  checked: boolean
  disabled?: boolean
  onPress?: () => void
}) {
  const colors = useTheme()
  return (
    <Pressable
      onPress={
        onPress
          ? () => {
              toggleHaptic(!checked)
              onPress()
            }
          : undefined
      }
      disabled={disabled}
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      style={({ pressed }) => [
        styles.row,
        pressed && { backgroundColor: colors.backgroundSelected },
        disabled && styles.disabled,
      ]}
    >
      <View
        style={[
          styles.box,
          checked
            ? { backgroundColor: colors.primary, borderColor: colors.primary }
            : { borderColor: colors.textSecondary },
        ]}
      >
        {checked ? <Icon name="check" size={14} color={colors.primaryForeground} /> : null}
      </View>
      <Text style={[styles.label, { color: colors.text }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  )
}

export type AnchoredMenuItem = {
  key: string
  label: string
  icon: IconName
  destructive?: boolean
  onPress: () => void
}

const ANCHOR_GAP = 6
const SCREEN_EDGE = Spacing.two

export function AnchoredPopoverMenu({
  anchor,
  groups,
  onClose,
}: {
  anchor: MenuAnchor
  groups: AnchoredMenuItem[][]
  onClose: () => void
}) {
  const insets = useSafeAreaInsets()
  const window = useWindowDimensions()
  const [menuHeight, setMenuHeight] = useState(0)

  const below = anchor.y + anchor.height + ANCHOR_GAP
  const above = anchor.y - ANCHOR_GAP - menuHeight
  const fitsBelow = below + menuHeight <= window.height - insets.bottom - SCREEN_EDGE
  const top = fitsBelow ? below : Math.max(insets.top + SCREEN_EDGE, above)
  const left = Math.max(
    SCREEN_EDGE,
    Math.min(
      window.width - SCREEN_EDGE - POPOVER_MENU_WIDTH,
      anchor.x + anchor.width - POPOVER_MENU_WIDTH,
    ),
  )

  const handleLayout = (event: LayoutChangeEvent) => setMenuHeight(event.nativeEvent.layout.height)
  const visibleGroups = groups.filter((group) => group.length > 0)

  return (
    <PopoverMenu
      position={{ top, left }}
      measured={menuHeight > 0}
      onLayout={handleLayout}
      onClose={onClose}
    >
      {visibleGroups.map((group, index) => (
        <View key={group[0]!.key}>
          {index > 0 ? <PopoverMenuDivider /> : null}
          {group.map((entry) => (
            <PopoverMenuRow
              key={entry.key}
              icon={entry.icon}
              label={entry.label}
              destructive={entry.destructive}
              onPress={entry.onPress}
            />
          ))}
        </View>
      ))}
    </PopoverMenu>
  )
}

export function PopoverMenuDivider() {
  const colors = useTheme()
  return <View style={[styles.divider, { backgroundColor: colors.inputBorder }]} />
}

const styles = StyleSheet.create({
  menu: {
    position: 'absolute',
    borderRadius: POPOVER_MENU_RADIUS,
    paddingVertical: Spacing.one,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 2,
    minHeight: 44,
    paddingHorizontal: Spacing.three - 4,
    marginHorizontal: Spacing.one,
    borderRadius: Shape.medium,
  },
  label: {
    flexShrink: 1,
    fontSize: 14,
    fontFamily: Fonts.medium,
  },
  grow: {
    flexGrow: 1,
  },
  box: {
    width: 18,
    height: 18,
    borderRadius: 2,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: Spacing.one,
    marginHorizontal: Spacing.three - 4,
  },
  disabled: {
    opacity: 0.4,
  },
})
