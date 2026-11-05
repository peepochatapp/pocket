import * as Clipboard from 'expo-clipboard'
import * as Haptics from 'expo-haptics'
import { Fragment, useCallback, useEffect, useState } from 'react'
import {
  Alert,
  Keyboard,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  type LayoutChangeEvent,
} from 'react-native'
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'

import { ChatRowView } from '@/components/chat/chat-message-row'
import { type IconName } from '@/components/ui/icon'
import { PopoverMenuDivider, PopoverMenuRow, type MenuAnchor } from '@/components/ui/popover-menu'
import { Fonts, Radius, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { usePerformance } from '@/context/performance-context'
import { useChatRole } from '@/hooks/chat/use-chat'
import { useTheme } from '@/hooks/use-theme'
import { chatStore, type ChatMessageRow } from '@/lib/chat/chat-store'
import { hasScope, moderationAccess, TIMEOUT_PRESETS } from '@/lib/chat/moderation'
import { banTwitchUser, deleteTwitchChatMessage } from '@/lib/twitch/twitch-api'
import { showSnackbar } from '@/lib/ui/snackbar'

const DELETE_SCOPE = 'moderator:manage:chat_messages'

/** The long-pressed message, where it sits on screen, and where across it the press landed. */
export type MessageMenuTarget = { row: ChatMessageRow; anchor: MenuAnchor | null; touchX: number | null }

type Props = {
  /** Null hides the menu. */
  target: MessageMenuTarget | null
  channelLogin: string
  canSend: boolean
  onClose: () => void
  onReply: (row: ChatMessageRow) => void
  onMention: (displayName: string) => void
}

type Page = 'main' | 'timeout'
type Shown = MessageMenuTarget & { channelLogin: string }
type Item = { key: string; label: string; icon: IconName; destructive?: boolean; submenu?: boolean; onPress: () => void }

const MENU_WIDTH = 248
/** Space between the lifted message and the screen edges. */
const INSET = Spacing.two + 2
const GAP = Spacing.two
const EDGE = Spacing.two
const OPEN_SPRING = { damping: 17, stiffness: 240, mass: 0.7 }
const MOVE_SPRING = { damping: 24, stiffness: 260, mass: 0.8 }
const CLOSE = { duration: 170, easing: Easing.out(Easing.quad) }

/**
 * What you can do with a long-pressed message. The message lifts out of chat
 * as a card, and the actions pop out beside it.
 */
export function MessageActionsMenu({ target, channelLogin, ...rest }: Props) {
  // Keep the last message (and its channel) while the menu animates out.
  const [shown, setShown] = useState<Shown | null>(target ? { ...target, channelLogin } : null)
  if (target && target.row !== shown?.row) {
    setShown({ ...target, channelLogin })
  }
  const handleDismissed = useCallback(() => setShown(null), [])
  if (!shown) return null
  return (
    <MenuBody
      key={shown.row.id}
      {...rest}
      shown={shown}
      visible={target !== null}
      onDismissed={handleDismissed}
    />
  )
}

function MenuBody({
  shown,
  visible,
  canSend,
  onClose,
  onReply,
  onMention,
  onDismissed,
}: Omit<Props, 'target' | 'channelLogin'> & { shown: Shown; visible: boolean; onDismissed: () => void }) {
  const { row, channelLogin } = shown
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const window = useWindowDimensions()
  const { reduceMotion } = usePerformance()
  const { account, config } = usePeepochat()
  const quickActions = config.chat.messageQuickActions
  const role = useChatRole(channelLogin)
  const [page, setPage] = useState<Page>('main')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [menuHeight, setMenuHeight] = useState(0)
  // Chat stays put under an open keyboard, so keep the menu above it.
  const [keyboardHeight] = useState(() => (Keyboard.isVisible() ? (Keyboard.metrics()?.height ?? 0) : 0))

  const { message } = row
  const name = message.displayName || message.userName
  const self = account?.login.toLowerCase() ?? ''
  const author = message.userName.toLowerCase()
  const isBroadcaster = self === channelLogin || Boolean(role?.isBroadcaster)
  const isModerator = isBroadcaster || Boolean(role?.isModerator)
  // Like Peepochat, offer delete on every message once you can moderate, and
  // let Twitch decide: it refuses some (a mod deleting the broadcaster's), and
  // deleteMessage passes its reason on.
  const canDelete = quickActions.deleteEnabled && !row.deleted && isModerator && hasScope(account, DELETE_SCOPE)
  const access = moderationAccess({
    account,
    channelLogin,
    self: role,
    target: { userId: message.userId, login: author, isModerator: message.flags.isModerator },
  })
  const canBan = access.canBan && Boolean(message.userId)

  /** Runs a moderation call; closes on success, shows the error in the menu otherwise. */
  const run = async (
    action: (auth: { broadcasterId: string; moderatorId: string; accessToken: string; clientId: string }) => Promise<void>,
    fallback: string
  ) => {
    const broadcasterId = chatStore.getRoomId(channelLogin)
    if (pending || !account || !broadcasterId) return
    setPending(true)
    setError(null)
    try {
      await action({ broadcasterId, moderatorId: account.id, accessToken: account.accessToken, clientId: account.clientId })
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      onClose()
    } catch (caught) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      setPage('main')
      setError(caught instanceof Error && caught.message ? caught.message : fallback)
    } finally {
      setPending(false)
    }
  }

  /** Closes right away; the result shows as a snackbar, like Peepochat's toast. */
  const deleteMessage = async () => {
    const broadcasterId = chatStore.getRoomId(channelLogin)
    if (!account || !broadcasterId) return
    onClose()
    try {
      await deleteTwitchChatMessage({
        broadcasterId,
        moderatorId: account.id,
        accessToken: account.accessToken,
        clientId: account.clientId,
        messageId: message.id,
      })
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      showSnackbar({ message: 'Message deleted', icon: 'delete' })
    } catch (caught) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      showSnackbar({
        message: caught instanceof Error && caught.message ? caught.message : "Couldn't delete the message.",
        icon: 'delete',
      })
    }
  }

  const confirmBan = () =>
    Alert.alert(`Ban ${name}?`, `They won't be able to chat in ${channelLogin} until pardoned.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Ban',
        style: 'destructive',
        onPress: () => void run((auth) => banTwitchUser({ ...auth, userId: message.userId! }), `Couldn't ban ${name}.`),
      },
    ])

  // Everyday actions and moderation are split by a divider.
  const groups: Item[][] = []
  if (page === 'main') {
    const everyday: Item[] = []
    if (canSend && !row.deleted) {
      if (quickActions.replyEnabled) {
        everyday.push({ key: 'reply', label: 'Reply', icon: 'reply', onPress: () => onReply(row) })
      }
      everyday.push({ key: 'mention', label: `Mention @${name}`, icon: 'mention', onPress: () => onMention(name) })
    }
    if (quickActions.copyEnabled) {
      everyday.push({
        key: 'copy',
        label: 'Copy message',
        icon: 'copy',
        onPress: () => {
          onClose()
          void Clipboard.setStringAsync(message.text)
          showSnackbar({ message: 'Message copied', icon: 'copy' })
        },
      })
    }
    const moderation: Item[] = []
    if (canDelete) {
      moderation.push({
        key: 'delete',
        label: 'Delete message',
        icon: 'delete',
        destructive: true,
        onPress: () => void deleteMessage(),
      })
    }
    if (quickActions.timeoutEnabled && canBan) {
      moderation.push({
        key: 'timeout',
        label: `Timeout ${name}`,
        icon: 'timer',
        submenu: true,
        onPress: () => setPage('timeout'),
      })
    }
    if (quickActions.banEnabled && canBan) {
      moderation.push({ key: 'ban', label: `Ban ${name}`, icon: 'ban', destructive: true, onPress: confirmBan })
    }
    if (everyday.length > 0) groups.push(everyday)
    if (moderation.length > 0) groups.push(moderation)
  } else {
    groups.push([{ key: 'back', label: `Timeout ${name}`, icon: 'back', onPress: () => setPage('main') }])
    groups.push(
      TIMEOUT_PRESETS.map((preset) => ({
        key: preset.short,
        label: preset.label,
        icon: 'timer' as const,
        onPress: () =>
          void run(
            (auth) => banTwitchUser({ ...auth, userId: message.userId!, durationSeconds: preset.seconds }),
            `Couldn't time out ${name}.`
          ),
      }))
    )
  }
  const hasMenu = groups.length > 0 || error !== null

  // Without a measured row (it scrolled away mid-press), lift from the bottom.
  const anchor = shown.anchor ?? {
    x: 0,
    y: window.height - insets.bottom - 120,
    width: window.width,
    height: 0,
  }
  const layout = placeMenu({
    anchor,
    menuHeight: hasMenu ? menuHeight : 0,
    gap: hasMenu ? GAP : 0,
    windowWidth: window.width,
    minTop: insets.top + EDGE,
    maxBottom: window.height - Math.max(insets.bottom, keyboardHeight) - EDGE,
  })
  const ready = !hasMenu || menuHeight > 0
  // Open on the side the message was pressed, so the actions sit near the thumb.
  const menuWidth = Math.min(MENU_WIDTH, window.width - INSET * 2)
  const onRight = shown.touchX !== null && shown.touchX > window.width / 2

  const progress = useSharedValue(0)
  const previewShift = useSharedValue(layout.previewTop - anchor.y)
  const menuTop = useSharedValue(layout.menuTop)

  // Follow the menu as it changes size (the timeout page is taller).
  useEffect(() => {
    const moving = progress.get() > 0 && !reduceMotion
    previewShift.set(moving ? withSpring(layout.previewTop - anchor.y, MOVE_SPRING) : layout.previewTop - anchor.y)
    menuTop.set(moving ? withSpring(layout.menuTop, MOVE_SPRING) : layout.menuTop)
  }, [anchor.y, layout.menuTop, layout.previewTop, menuTop, previewShift, progress, reduceMotion])

  useEffect(() => {
    if (!ready) return
    if (visible) {
      progress.set(reduceMotion ? withTiming(1, { duration: 120 }) : withSpring(1, OPEN_SPRING))
    } else {
      progress.set(
        withTiming(0, reduceMotion ? { duration: 100 } : CLOSE, (finished) => {
          if (finished) scheduleOnRN(onDismissed)
        })
      )
    }
  }, [onDismissed, progress, ready, reduceMotion, visible])

  // Closed before the menu was ever measured: nothing to animate out.
  useEffect(() => {
    if (!visible && !ready) onDismissed()
  }, [onDismissed, ready, visible])

  const { scale } = layout
  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), [0, 1], [0, 1], 'clamp'),
  }))
  const previewStyle = useAnimatedStyle(() => {
    const p = progress.get()
    const clamped = Math.min(Math.max(p, 0), 1)
    return {
      transform: [
        { translateY: previewShift.get() * clamped },
        // Settles in from a touch smaller than the final size, like a lift.
        { scale: interpolate(p, [0, 1], [1, scale]) },
      ],
      borderRadius: (Radius.lg / scale) * clamped,
      elevation: 16 * clamped,
    }
  })
  const menuStyle = useAnimatedStyle(() => {
    const p = progress.get()
    return {
      top: menuTop.get(),
      opacity: interpolate(p, [0, 0.6], [0, 1], 'clamp'),
      // Unclamped, so the spring's overshoot reads as a small pop.
      transform: [{ scale: interpolate(p, [0, 1], [0.5, 1]) }],
    }
  })

  const handleMenuLayout = (event: LayoutChangeEvent) => setMenuHeight(event.nativeEvent.layout.height)

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.sheetBackdrop }, backdropStyle]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close message actions" />
      </Animated.View>

      <Animated.View
        pointerEvents="none"
        style={[
          styles.preview,
          {
            top: anchor.y,
            left: anchor.x,
            width: anchor.width,
            height: layout.previewHeight,
            backgroundColor: colors.chatBackground,
          },
          previewStyle,
        ]}>
        <ChatRowView row={row} colors={colors} />
      </Animated.View>

      {hasMenu ? (
        <Animated.View
          onLayout={handleMenuLayout}
          accessibilityRole="menu"
          style={[
            styles.menu,
            {
              left: onRight ? window.width - INSET - menuWidth : INSET,
              width: menuWidth,
              backgroundColor: colors.background,
              borderColor: colors.chromeButtonBorder,
              transformOrigin: `${onRight ? 'right' : 'left'} ${layout.menuBelow ? 'top' : 'bottom'}`,
            },
            menuStyle,
          ]}>
          {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}
          {groups.map((group, index) => (
            <Fragment key={group[0].key}>
              {index > 0 || error ? <PopoverMenuDivider /> : null}
              {group.map((item) => (
                <PopoverMenuRow
                  key={item.key}
                  icon={item.icon}
                  label={item.label}
                  destructive={item.destructive}
                  submenu={item.submenu}
                  disabled={pending}
                  onPress={item.onPress}
                />
              ))}
            </Fragment>
          ))}
        </Animated.View>
      ) : null}
    </Modal>
  )
}

/**
 * Where the lifted message and its menu go. The message stays where it is
 * when the menu fits below or above it; otherwise it slides just far enough
 * to make room, and very tall messages are cut off at the bottom.
 */
function placeMenu({
  anchor,
  menuHeight,
  gap,
  windowWidth,
  minTop,
  maxBottom,
}: {
  anchor: MenuAnchor
  menuHeight: number
  gap: number
  windowWidth: number
  minTop: number
  maxBottom: number
}) {
  const scale = (windowWidth - INSET * 2) / windowWidth
  const room = Math.max(maxBottom - minTop - menuHeight - gap, 48)
  const previewHeight = Math.min(anchor.height, room / scale)
  const visualHeight = previewHeight * scale
  const onScreen = anchor.y >= minTop && anchor.y + visualHeight <= maxBottom

  if (onScreen && anchor.y + visualHeight + gap + menuHeight <= maxBottom) {
    return { scale, previewHeight, previewTop: anchor.y, menuTop: anchor.y + visualHeight + gap, menuBelow: true }
  }
  if (onScreen && anchor.y - gap - menuHeight >= minTop) {
    return { scale, previewHeight, previewTop: anchor.y, menuTop: anchor.y - gap - menuHeight, menuBelow: false }
  }
  const previewTop = Math.min(Math.max(anchor.y, minTop), maxBottom - menuHeight - gap - visualHeight)
  return { scale, previewHeight, previewTop, menuTop: previewTop + visualHeight + gap, menuBelow: true }
}

const styles = StyleSheet.create({
  preview: {
    position: 'absolute',
    overflow: 'hidden',
    // Scale from the top edge, so the message stays lined up with where it was.
    transformOrigin: 'center top',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
  },
  menu: {
    position: 'absolute',
    borderRadius: Radius.lg,
    borderWidth: 1,
    paddingVertical: Spacing.one,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 12,
  },
  error: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 13,
    fontFamily: Fonts.medium,
  },
})
