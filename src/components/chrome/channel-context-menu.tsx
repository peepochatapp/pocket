import * as Haptics from 'expo-haptics'
import { useState } from 'react'
import {
  Alert,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Icon, type IconName } from '@/components/ui/icon'
import { Fonts, Radius, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { usePerformance } from '@/context/performance-context'
import { useChatMeta } from '@/hooks/chat/use-chat'
import { useTheme } from '@/hooks/use-theme'
import { chatStore } from '@/lib/chat/chat-store'
import type { TwitchChannel } from '@/lib/peepochat/config'

/** Window coordinates of the rail icon the menu points at. */
export type MenuAnchor = { x: number; y: number; width: number; height: number }

type Props = {
  /** The channel the menu is for; null hides it. */
  channel: TwitchChannel | null
  anchor: MenuAnchor | null
  onClose: () => void
}

const MENU_WIDTH = 216
const CARET = 12
const ANCHOR_GAP = 10
const EDGE = Spacing.two

/** Small popover beside a rail icon: mark read, unread dot and live notification toggles, remove. */
export function ChannelContextMenu({ channel, anchor, onClose }: Props) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const window = useWindowDimensions()
  const { config, updateChannel, removeChannel } = usePeepochat()
  const unreadByDefault = config.highlights.unreadIndicatorsEnabled
  const liveByDefault = config.highlights.livePushNotificationsEnabled
  const meta = useChatMeta()
  const { reduceMotion } = usePerformance()
  const [menuHeight, setMenuHeight] = useState(0)

  if (!channel || !anchor) return null

  const { login } = channel
  const name = channel.displayName || login
  const activity = meta.activity[login]
  const hasUnread = Boolean(activity?.unread || activity?.mentions)
  // A per-channel choice overrides the global setting until it matches it again.
  const unreadIndicators = channel.unreadIndicators ?? unreadByDefault
  const liveNotifications = channel.liveNotifications ?? liveByDefault

  // Centre the menu on the icon, kept inside the safe area.
  const anchorMid = anchor.y + anchor.height / 2
  const minTop = insets.top + EDGE
  const maxTop = window.height - insets.bottom - EDGE - menuHeight
  const top = Math.max(minTop, Math.min(maxTop, anchorMid - menuHeight / 2))
  const caretTop = Math.max(Radius.lg, Math.min(menuHeight - Radius.lg, anchorMid - top)) - CARET / 2

  const handleLayout = (event: LayoutChangeEvent) => setMenuHeight(event.nativeEvent.layout.height)

  const markRead = () => {
    chatStore.markRead(login)
    onClose()
  }

  const toggleUnread = () => {
    void Haptics.selectionAsync()
    const next = !unreadIndicators
    updateChannel(login, { unreadIndicators: next === unreadByDefault ? undefined : next })
  }

  const toggleLive = () => {
    void Haptics.selectionAsync()
    const next = !liveNotifications
    updateChannel(login, { liveNotifications: next === liveByDefault ? undefined : next })
  }

  const confirmRemove = () => {
    onClose()
    Alert.alert(`Remove ${name}?`, 'You can add the channel again at any time.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => removeChannel(login) },
    ])
  }

  return (
    <Modal
      visible
      transparent
      animationType={reduceMotion ? 'none' : 'fade'}
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close menu" />
      <View
        onLayout={handleLayout}
        accessibilityRole="menu"
        style={[
          styles.menu,
          {
            top,
            left: anchor.x + anchor.width + ANCHOR_GAP,
            backgroundColor: colors.background,
            borderColor: colors.chromeButtonBorder,
            opacity: menuHeight > 0 ? 1 : 0,
          },
        ]}>
        <View
          style={[
            styles.caret,
            { top: caretTop, backgroundColor: colors.background, borderColor: colors.chromeButtonBorder },
          ]}
        />
        <MenuRow icon="markRead" label="Mark as read" disabled={!hasUnread} onPress={markRead} />
        <View style={[styles.divider, { backgroundColor: colors.divider }]} />
        <CheckRow label="Unread indicators" checked={unreadIndicators} onPress={toggleUnread} />
        <CheckRow label="Live notifications" checked={liveNotifications} onPress={toggleLive} />
        <View style={[styles.divider, { backgroundColor: colors.divider }]} />
        <MenuRow icon="delete" label={`Remove ${name}`} destructive onPress={confirmRemove} />
      </View>
    </Modal>
  )
}

function MenuRow({
  icon,
  label,
  destructive = false,
  disabled = false,
  onPress,
}: {
  icon: IconName
  label: string
  destructive?: boolean
  disabled?: boolean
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
        pressed && { backgroundColor: colors.backgroundElement },
        disabled && styles.disabled,
      ]}>
      <Icon name={icon} size={20} color={color} />
      <Text style={[styles.label, { color }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  )
}

function CheckRow({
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
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      style={({ pressed }) => [
        styles.row,
        pressed && { backgroundColor: colors.backgroundElement },
        disabled && styles.disabled,
      ]}>
      <View
        style={[
          styles.box,
          checked
            ? { backgroundColor: colors.primary, borderColor: colors.chatLink }
            : { backgroundColor: colors.backgroundElement, borderColor: colors.inputBorder },
        ]}>
        {checked ? <Icon name="check" size={14} color={colors.primaryForeground} /> : null}
      </View>
      <Text style={[styles.label, { color: colors.text }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  menu: {
    position: 'absolute',
    width: MENU_WIDTH,
    borderRadius: Radius.lg,
    borderWidth: 1,
    paddingVertical: Spacing.one,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 12,
  },
  // A rotated square; its left and bottom borders form the arrow's outline.
  caret: {
    position: 'absolute',
    left: -CARET / 2,
    width: CARET,
    height: CARET,
    borderLeftWidth: 1,
    borderBottomWidth: 1,
    transform: [{ rotate: '45deg' }],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 2,
    minHeight: 38,
    paddingHorizontal: Spacing.three - 4,
    marginHorizontal: Spacing.one,
    borderRadius: Radius.sm,
  },
  label: {
    flexShrink: 1,
    fontSize: 14,
    fontFamily: Fonts.medium,
  },
  box: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: Spacing.one,
  },
  disabled: {
    opacity: 0.4,
  },
})
