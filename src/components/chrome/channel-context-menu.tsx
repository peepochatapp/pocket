import * as Haptics from 'expo-haptics'
import { useState, useSyncExternalStore } from 'react'
import { Alert, StyleSheet, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import {
  POPOVER_MENU_WIDTH,
  PopoverMenu,
  PopoverMenuCheckRow,
  PopoverMenuDivider,
  PopoverMenuRow,
  type MenuAnchor,
} from '@/components/ui/popover-menu'
import { Radius, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useRemoveChannel } from '@/hooks/use-remove-channel'
import { useTheme } from '@/hooks/use-theme'
import { chatStore } from '@/lib/chat/chat-store'
import { useUnreadPingsByChannel } from '@/lib/notifications/notification-center'
import type { TwitchChannel } from '@/lib/peepochat/config'

export type { MenuAnchor }

type Props = {
  /** The channel the menu is for; null hides it. */
  channel: TwitchChannel | null
  anchor: MenuAnchor | null
  onClose: () => void
}

const CARET = 12
const ANCHOR_GAP = 10
const EDGE = Spacing.two

/** Small popover beside a rail icon: mark read, unread dot and live notification toggles, remove. */
export function ChannelContextMenu({ channel, anchor, onClose }: Props) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const window = useWindowDimensions()
  const { config, updateChannel } = usePeepochat()
  const removeChannel = useRemoveChannel()
  const unreadByDefault = config.highlights.unreadIndicatorsEnabled
  const liveByDefault = config.highlights.livePushNotificationsEnabled
  const unreadPings = useUnreadPingsByChannel()
  const hasUnread =
    useSyncExternalStore(chatStore.subscribeMeta, () =>
      Boolean(channel && chatStore.getMeta().activity[channel.login]?.unread)
    ) || Boolean(channel && unreadPings[channel.login])
  const [menuHeight, setMenuHeight] = useState(0)

  if (!channel || !anchor) return null

  const { login } = channel
  const name = channel.displayName || login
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
    <PopoverMenu
      position={{ top, left: anchor.x + anchor.width + ANCHOR_GAP }}
      measured={menuHeight > 0}
      width={POPOVER_MENU_WIDTH}
      onLayout={handleLayout}
      onClose={onClose}>
      <View
        style={[
          styles.caret,
          { top: caretTop, backgroundColor: colors.background, borderColor: colors.chromeButtonBorder },
        ]}
      />
      <PopoverMenuRow icon="markRead" label="Mark as read" disabled={!hasUnread} onPress={markRead} />
      <PopoverMenuDivider />
      <PopoverMenuCheckRow label="Unread indicators" checked={unreadIndicators} onPress={toggleUnread} />
      <PopoverMenuCheckRow label="Live notifications" checked={liveNotifications} onPress={toggleLive} />
      <PopoverMenuDivider />
      <PopoverMenuRow icon="delete" label={`Remove ${name}`} destructive onPress={confirmRemove} />
    </PopoverMenu>
  )
}

const styles = StyleSheet.create({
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
})
