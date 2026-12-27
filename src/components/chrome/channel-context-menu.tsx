import { useState, useSyncExternalStore, type ReactNode } from 'react'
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
import { useSplitView } from '@/hooks/use-split-view'
import { useTheme } from '@/hooks/use-theme'
import { chatStore } from '@/lib/chat/chat-store'
import { useUnreadPingsByChannel } from '@/lib/notifications/notification-center'
import type { TwitchChannel } from '@/lib/peepochat/config'
import { findSplit, type ChatSplit } from '@/lib/peepochat/splits'

export type { MenuAnchor }

const CARET = 12
const ANCHOR_GAP = 10
const EDGE = Spacing.two

function RailMenu({
  anchor,
  onClose,
  children,
}: {
  anchor: MenuAnchor
  onClose: () => void
  children: ReactNode
}) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const window = useWindowDimensions()
  const [menuHeight, setMenuHeight] = useState(0)

  const anchorMid = anchor.y + anchor.height / 2
  const minTop = insets.top + EDGE
  const maxTop = window.height - insets.bottom - EDGE - menuHeight
  const top = Math.max(minTop, Math.min(maxTop, anchorMid - menuHeight / 2))
  const caretTop =
    Math.max(POPOVER_MENU_RADIUS, Math.min(menuHeight - POPOVER_MENU_RADIUS, anchorMid - top)) -
    CARET / 2

  const handleLayout = (event: LayoutChangeEvent) => setMenuHeight(event.nativeEvent.layout.height)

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
      {children}
    </PopoverMenu>
  )
}

/** Reading and notification options, applied to every channel given. */
function ChannelOptionRows({
  channels,
  onClose,
}: {
  channels: TwitchChannel[]
  onClose: () => void
}) {
  const { config, updateChannel } = usePeepochat()
  const unreadByDefault = config.highlights.unreadIndicatorsEnabled
  const liveByDefault = config.highlights.livePushNotificationsEnabled
  const unreadPings = useUnreadPingsByChannel()
  const hasUnread =
    useSyncExternalStore(chatStore.subscribeMeta, () =>
      channels.some(({ login }) => chatStore.getMeta().activity[login]?.unread),
    ) || channels.some(({ login }) => unreadPings[login])
  const unreadIndicators = channels.every((entry) => entry.unreadIndicators ?? unreadByDefault)
  const liveNotifications = channels.every((entry) => entry.liveNotifications ?? liveByDefault)

  const markRead = () => {
    for (const { login } of channels) chatStore.markRead(login)
    onClose()
  }

  const toggleUnread = () => {
    const next = !unreadIndicators
    for (const { login } of channels)
      updateChannel(login, { unreadIndicators: next === unreadByDefault ? undefined : next })
  }

  const toggleLive = () => {
    const next = !liveNotifications
    for (const { login } of channels)
      updateChannel(login, { liveNotifications: next === liveByDefault ? undefined : next })
  }

  return (
    <>
      <PopoverMenuRow
        icon="markRead"
        label="Mark as read"
        disabled={!hasUnread}
        onPress={markRead}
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
    </>
  )
}

export function ChannelContextMenu({
  channel,
  anchor,
  onClose,
  onSplit,
}: {
  channel: TwitchChannel | null
  anchor: MenuAnchor | null
  onClose: () => void
  onSplit: () => void
}) {
  const { channels, splits, activeChannelLogin, splitChannels, unsplitChannels } = usePeepochat()
  const { canSplit } = useSplitView()
  const removeChannel = useRemoveChannel()

  if (!channel || !anchor) return null

  const { login } = channel
  const name = channel.displayName || login
  const split = findSplit(splits, login)
  const active = channels.find((entry) => entry.login === activeChannelLogin)
  const partner =
    canSplit && !split && active && active.login !== login && !findSplit(splits, active.login)
      ? active
      : null

  const confirmRemove = () => {
    onClose()
    Alert.alert(`Remove ${name}?`, 'You can add the channel again at any time.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => removeChannel(login) },
    ])
  }

  return (
    <RailMenu anchor={anchor} onClose={onClose}>
      <ChannelOptionRows channels={[channel]} onClose={onClose} />
      {partner ? (
        <PopoverMenuRow
          icon="split"
          label={`Split with ${partner.displayName || partner.login}`}
          onPress={() => {
            splitChannels(partner.login, login)
            onClose()
            onSplit()
          }}
        />
      ) : null}
      {split ? (
        <PopoverMenuRow
          icon="ungroup"
          label="Ungroup split"
          onPress={() => {
            unsplitChannels(split.id)
            onClose()
          }}
        />
      ) : null}
      <PopoverMenuRow icon="delete" label={`Remove ${name}`} destructive onPress={confirmRemove} />
    </RailMenu>
  )
}

export function SplitContextMenu({
  split,
  anchor,
  onClose,
}: {
  split: ChatSplit | null
  anchor: MenuAnchor | null
  onClose: () => void
}) {
  const { channels, unsplitChannels } = usePeepochat()
  if (!split || !anchor) return null

  return (
    <RailMenu anchor={anchor} onClose={onClose}>
      <ChannelOptionRows
        channels={channels.filter((channel) => split.channels.includes(channel.login))}
        onClose={onClose}
      />
      <PopoverMenuRow
        icon="ungroup"
        label="Ungroup split"
        onPress={() => {
          unsplitChannels(split.id)
          onClose()
        }}
      />
    </RailMenu>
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
