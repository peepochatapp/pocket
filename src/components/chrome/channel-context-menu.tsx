import { useState, useSyncExternalStore } from 'react'
import { Alert, StyleSheet, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import {
  POPOVER_MENU_RADIUS,
  POPOVER_MENU_WIDTH,
  PopoverMenu,
  PopoverMenuCheckRow,
  PopoverMenuDivider,
  PopoverMenuRow,
  popoverMenuSurface,
  type MenuAnchor,
} from '@/components/ui/popover-menu'
import { Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useRemoveChannel } from '@/hooks/use-remove-channel'
import { useTheme } from '@/hooks/use-theme'
import { chatStore } from '@/lib/chat/chat-store'
import { useUnreadPingsByChannel } from '@/lib/notifications/notification-center'
import type { TwitchChannel } from '@/lib/peepochat/config'
import { closeStream, useWatchedStream } from '@/lib/player/player-store'

export type { MenuAnchor }

type Props = {
  channel: TwitchChannel | null
  anchor: MenuAnchor | null
  onClose: () => void
  onWatch: (login: string) => void
}

const CARET = 12
const ANCHOR_GAP = 10
const EDGE = Spacing.two

export function ChannelContextMenu({ channel, anchor, onClose, onWatch }: Props) {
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
      Boolean(channel && chatStore.getMeta().activity[channel.login]?.unread),
    ) || Boolean(channel && unreadPings[channel.login])
  const [menuHeight, setMenuHeight] = useState(0)
  const watchedLogin = useWatchedStream()

  if (!channel || !anchor) return null

  const { login } = channel
  const name = channel.displayName || login
  const unreadIndicators = channel.unreadIndicators ?? unreadByDefault
  const liveNotifications = channel.liveNotifications ?? liveByDefault

  const anchorMid = anchor.y + anchor.height / 2
  const minTop = insets.top + EDGE
  const maxTop = window.height - insets.bottom - EDGE - menuHeight
  const top = Math.max(minTop, Math.min(maxTop, anchorMid - menuHeight / 2))
  const caretTop =
    Math.max(POPOVER_MENU_RADIUS, Math.min(menuHeight - POPOVER_MENU_RADIUS, anchorMid - top)) -
    CARET / 2

  const handleLayout = (event: LayoutChangeEvent) => setMenuHeight(event.nativeEvent.layout.height)

  const markRead = () => {
    chatStore.markRead(login)
    onClose()
  }

  const toggleUnread = () => {
    const next = !unreadIndicators
    updateChannel(login, { unreadIndicators: next === unreadByDefault ? undefined : next })
  }

  const toggleLive = () => {
    const next = !liveNotifications
    updateChannel(login, { liveNotifications: next === liveByDefault ? undefined : next })
  }

  const watching = watchedLogin === login
  const toggleWatch = () => {
    onClose()
    if (watching) closeStream()
    else onWatch(login)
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
      onClose={onClose}
    >
      <View
        style={[
          styles.caret,
          {
            top: caretTop,
            backgroundColor: popoverMenuSurface(colors),
          },
        ]}
      />
      <PopoverMenuRow
        icon="markRead"
        label="Mark as read"
        disabled={!hasUnread}
        onPress={markRead}
      />
      <PopoverMenuRow
        icon={watching ? 'close' : 'watch'}
        label={watching ? 'Stop watching' : 'Watch stream'}
        onPress={toggleWatch}
      />
      <PopoverMenuDivider />
      <PopoverMenuCheckRow
        label="Unread indicators"
        checked={unreadIndicators}
        onPress={toggleUnread}
      />
      <PopoverMenuCheckRow
        label="Live notifications"
        checked={liveNotifications}
        onPress={toggleLive}
      />
      <PopoverMenuDivider />
      <PopoverMenuRow icon="delete" label={`Remove ${name}`} destructive onPress={confirmRemove} />
    </PopoverMenu>
  )
}

const styles = StyleSheet.create({
  caret: {
    position: 'absolute',
    left: -CARET / 2,
    width: CARET,
    height: CARET,
    borderRadius: 2,
    transform: [{ rotate: '45deg' }],
  },
})
