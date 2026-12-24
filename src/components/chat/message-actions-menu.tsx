import * as Clipboard from 'expo-clipboard'
import * as Haptics from 'expo-haptics'
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import {
  Alert,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
  type TextLayoutEvent,
  type TextStyle,
} from 'react-native'
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'

import {
  ChatDisplayOverride,
  formatSentAt,
  formatTimestamp,
  inlineFit,
  useChatDisplay,
} from '@/components/chat/chat-display'
import { ChatRowBody, HISTORICAL_OPACITY, timestampStyle } from '@/components/chat/chat-message-row'
import { Icon, type IconName } from '@/components/ui/icon'
import type { MenuAnchor, TouchPoint } from '@/components/ui/popover-menu'
import { Fonts, Radius, Shape, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { usePerformance } from '@/context/performance-context'
import { useChatRole } from '@/hooks/chat/use-chat'
import { useTheme } from '@/hooks/use-theme'
import { chatStore, type ChatMessageRow } from '@/lib/chat/chat-store'
import { hasScope, moderationAccess, TIMEOUT_PRESETS } from '@/lib/chat/moderation'
import { banTwitchUser, deleteTwitchChatMessage } from '@/lib/twitch/twitch-api'
import { showSnackbar } from '@/lib/ui/snackbar'

const DELETE_SCOPE = 'moderator:manage:chat_messages'

export type MessageMenuTarget = {
  row: ChatMessageRow
  anchor: MenuAnchor | null
  touch: TouchPoint | null
}

type Props = {
  target: MessageMenuTarget | null
  channelLogin: string
  canSend: boolean
  onClose: () => void
  onReply: (row: ChatMessageRow) => void
  onMention: (displayName: string) => void
}

type StampMetrics = { width: number; height: number; baseline: number }
type Page = 'main' | 'timeout'
type Shown = MessageMenuTarget & { channelLogin: string }
type Item = {
  key: string
  label: string
  icon?: IconName
  text?: string
  destructive?: boolean
  onPress: () => void
}

const BUTTON_SIZE = 48
const MENU_PADDING = Spacing.one
const MENU_BORDER = 1
const MENU_CHROME = (MENU_PADDING + MENU_BORDER) * 2
const DIVIDER_WIDTH = Spacing.two + 1
const ERROR_MIN_WIDTH = 240
const ABOVE_BIAS = 48
const REFLOW_END = 0.8
const EN_SPACE = '\u2002'
const PREVIEW_PADDING = Radius.lg
const INSET = Spacing.two + 2
const GAP = Spacing.two
const EDGE = Spacing.two
const OPEN_SPRING = { damping: 17, stiffness: 240, mass: 0.7 }
const MOVE_SPRING = { damping: 24, stiffness: 260, mass: 0.8 }
const CLOSE = { duration: 170, easing: Easing.out(Easing.quad) }

export function MessageActionsMenu({ target, channelLogin, ...rest }: Props) {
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
}: Omit<Props, 'target' | 'channelLogin'> & {
  shown: Shown
  visible: boolean
  onDismissed: () => void
}) {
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
  const [messageLayout, setMessageLayout] = useState<{ y: number; height: number } | null>(null)
  const [stamp, setStamp] = useState<StampMetrics | null>(null)
  const display = useChatDisplay()
  const previewDisplay = useMemo(
    () => ({
      ...display,
      timestampFormat: 'none' as const,
      alternatingRows: false,
      separators: false,
    }),
    [display],
  )
  const [keyboardHeight] = useState(() =>
    Keyboard.isVisible() ? (Keyboard.metrics()?.height ?? 0) : 0,
  )

  const { message } = row
  const name = message.displayName || message.userName
  const sentAt = formatSentAt(message.receivedAt, display.timestampFormat)
  const self = account?.login.toLowerCase() ?? ''
  const author = message.userName.toLowerCase()
  const isBroadcaster = self === channelLogin || Boolean(role?.isBroadcaster)
  const isModerator = isBroadcaster || Boolean(role?.isModerator)
  const canDelete =
    quickActions.deleteEnabled && !row.deleted && isModerator && hasScope(account, DELETE_SCOPE)
  const access = moderationAccess({
    account,
    channelLogin,
    self: role,
    target: { userId: message.userId, login: author, isModerator: message.flags.isModerator },
  })
  const canBan = access.canBan && Boolean(message.userId)

  const run = async (
    action: (auth: {
      broadcasterId: string
      moderatorId: string
      accessToken: string
      clientId: string
    }) => Promise<void>,
    fallback: string,
  ) => {
    const broadcasterId = chatStore.getRoomId(channelLogin)
    if (pending || !account || !broadcasterId) return
    setPending(true)
    setError(null)
    try {
      await action({
        broadcasterId,
        moderatorId: account.id,
        accessToken: account.accessToken,
        clientId: account.clientId,
      })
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
        message:
          caught instanceof Error && caught.message
            ? caught.message
            : "Couldn't delete the message.",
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
        onPress: () =>
          void run(
            (auth) => banTwitchUser({ ...auth, userId: message.userId! }),
            `Couldn't ban ${name}.`,
          ),
      },
    ])

  const everyday: Item[] = []
  if (canSend && !row.deleted && quickActions.replyEnabled) {
    everyday.push({ key: 'reply', label: 'Reply', icon: 'reply', onPress: () => onReply(row) })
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
  if (canSend && !row.deleted) {
    everyday.push({
      key: 'mention',
      label: `Mention @${name}`,
      icon: 'mention',
      onPress: () => onMention(name),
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
      onPress: () => setPage('timeout'),
    })
  }
  if (quickActions.banEnabled && canBan) {
    moderation.push({
      key: 'ban',
      label: `Ban ${name}`,
      icon: 'ban',
      destructive: true,
      onPress: confirmBan,
    })
  }
  const mainGroups = [everyday, moderation].filter((group) => group.length > 0)
  const timeoutGroups: Item[][] = [
    [{ key: 'back', label: 'Back', icon: 'back', onPress: () => setPage('main') }],
    TIMEOUT_PRESETS.map((preset) => ({
      key: preset.short,
      label: `Timeout ${name} for ${preset.label}`,
      text: preset.short,
      onPress: () =>
        void run(
          (auth) =>
            banTwitchUser({ ...auth, userId: message.userId!, durationSeconds: preset.seconds }),
          `Couldn't time out ${name}.`,
        ),
    })),
  ]
  const groups = page === 'main' ? mainGroups : timeoutGroups
  const hasMenu = groups.length > 0 || error !== null

  const anchor = shown.anchor ?? {
    x: 0,
    y: window.height - insets.bottom - 120,
    width: window.width,
    height: 0,
  }
  const touch = shown.touch ?? { x: anchor.x, y: anchor.y + anchor.height / 2 }
  const headerHeight = messageLayout?.y ?? 0
  const previewStart = anchor.y - headerHeight
  const layout = placeVertically({
    previewStart,
    contentHeight: messageLayout ? headerHeight + messageLayout.height + PREVIEW_PADDING : 0,
    touchY: touch.y,
    menuHeight: hasMenu ? menuHeight : 0,
    gap: hasMenu ? GAP : 0,
    minTop: insets.top + EDGE,
    maxBottom: window.height - Math.max(insets.bottom, keyboardHeight) - EDGE,
  })
  const timestamp = formatTimestamp(message.receivedAt, display.timestampFormat)
  const stampStyle: TextStyle = {
    ...display.fonts.regular,
    ...timestampStyle(display.fontSize, colors),
    fontStyle: message.flags.isAction ? 'italic' : 'normal',
  }
  const stampReady = timestamp === null || stamp !== null || Platform.OS === 'web'
  const ready = messageLayout !== null && stampReady && (!hasMenu || menuHeight > 0)

  const minLeft = insets.left + INSET
  const maxRight = window.width - insets.right - INSET
  const mainRow = measureRow(mainGroups, maxRight - minLeft)
  const { reversed } = placeHorizontally({ ...mainRow, touchX: touch.x, minLeft, maxRight })
  const menuRow = measureRow(groups, maxRight - minLeft)
  const menuWidth = error
    ? Math.min(Math.max(menuRow.width, ERROR_MIN_WIDTH), maxRight - minLeft)
    : menuRow.width
  const { left: menuLeft } = placeHorizontally({
    width: menuWidth,
    buttonWidth: menuRow.buttonWidth,
    touchX: touch.x,
    minLeft,
    maxRight,
    reversed,
  })

  const progress = useSharedValue(0)
  const previewTop = useSharedValue(layout.previewTop)
  const menuTop = useSharedValue(layout.menuTop)

  useEffect(() => {
    const moving = progress.get() > 0 && !reduceMotion
    previewTop.set(moving ? withSpring(layout.previewTop, MOVE_SPRING) : layout.previewTop)
    menuTop.set(moving ? withSpring(layout.menuTop, MOVE_SPRING) : layout.menuTop)
  }, [layout.menuTop, layout.previewTop, menuTop, previewTop, progress, reduceMotion])

  useEffect(() => {
    if (!ready) return
    if (visible) {
      progress.set(reduceMotion ? withTiming(1, { duration: 120 }) : withSpring(1, OPEN_SPRING))
    } else {
      progress.set(
        withTiming(0, reduceMotion ? { duration: 100 } : CLOSE, (finished) => {
          if (finished) scheduleOnRN(onDismissed)
        }),
      )
    }
  }, [onDismissed, progress, ready, reduceMotion, visible])

  useEffect(() => {
    if (!visible && !ready) onDismissed()
  }, [onDismissed, ready, visible])

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), [0, 1], [0, 1], 'clamp'),
  }))
  const previewStyle = useAnimatedStyle(() => {
    const p = progress.get()
    const clamped = Math.min(Math.max(p, 0), 1)
    const inset = INSET * p
    return {
      opacity: p > 0 ? 1 : 0,
      left: anchor.x + inset,
      width: anchor.width - inset * 2,
      height: interpolate(clamped, [0, 1], [anchor.height, layout.previewHeight]),
      borderRadius: Radius.lg * clamped,
      elevation: 16 * clamped,
      transform: [{ translateY: interpolate(clamped, [0, 1], [anchor.y, previewTop.get()]) }],
    }
  })
  const contentStyle = useAnimatedStyle(() => {
    const p = progress.get()
    return {
      width: anchor.width - INSET * 2 * interpolate(p, [0, REFLOW_END], [0, 1], 'clamp'),
      opacity: interpolate(p, [0, 1], [row.historical ? HISTORICAL_OPACITY : 1, 1], 'clamp'),
      transform: [{ translateY: interpolate(p, [0, 1], [-headerHeight, 0], 'clamp') }],
    }
  })
  const sentAtStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), [0.2, REFLOW_END], [0, 1], 'clamp'),
  }))
  const menuStyle = useAnimatedStyle(() => {
    const p = progress.get()
    return {
      top: menuTop.get(),
      opacity: interpolate(p, [0, 0.6], [0, 1], 'clamp'),
      transform: [{ scale: interpolate(p, [0, 1], [0.5, 1]) }],
    }
  })

  const handleMenuLayout = (event: LayoutChangeEvent) =>
    setMenuHeight(event.nativeEvent.layout.height)
  const handleMessageLayout = (event: LayoutChangeEvent) => {
    const { y, height } = event.nativeEvent.layout
    setMessageLayout({ y, height })
  }
  const handleStampLayout = (event: TextLayoutEvent) => {
    const line = event.nativeEvent.lines[0]
    if (line) {
      setStamp({ width: line.width, height: line.height, baseline: line.y + line.ascender })
    }
  }

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <Animated.View
        style={[StyleSheet.absoluteFill, { backgroundColor: colors.sheetBackdrop }, backdropStyle]}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel="Close message actions"
        />
      </Animated.View>

      <Animated.View
        pointerEvents="none"
        style={[styles.preview, { backgroundColor: colors.chatBackground }, previewStyle]}
      >
        <Animated.View style={[styles.previewContent, contentStyle]}>
          {sentAt ? (
            <Animated.Text
              style={[
                styles.sentAt,
                display.fonts.regular,
                { color: colors.chatTimestamp },
                sentAtStyle,
              ]}
            >
              {sentAt}
            </Animated.Text>
          ) : null}
          <ChatDisplayOverride value={previewDisplay}>
            <ChatRowBody
              row={row}
              colors={colors}
              dimHistorical={false}
              timestampSlot={
                timestamp && stamp ? (
                  <CollapsingTimestamp
                    value={timestamp}
                    metrics={stamp}
                    fontSize={display.fontSize}
                    style={stampStyle}
                    progress={progress}
                  />
                ) : undefined
              }
            />
          </ChatDisplayOverride>
        </Animated.View>
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.previewContent, styles.measure, { width: anchor.width - INSET * 2 }]}
        >
          {sentAt ? <Text style={[styles.sentAt, display.fonts.regular]}>{sentAt}</Text> : null}
          <View onLayout={handleMessageLayout}>
            <ChatDisplayOverride value={previewDisplay}>
              <ChatRowBody row={row} colors={colors} />
            </ChatDisplayOverride>
          </View>
          {timestamp ? (
            <Text style={[styles.stampMeasure, stampStyle]} onTextLayout={handleStampLayout}>
              {timestamp + EN_SPACE}
            </Text>
          ) : null}
        </View>
      </Animated.View>

      {hasMenu ? (
        <Animated.View
          onLayout={handleMenuLayout}
          accessibilityRole="menu"
          style={[
            styles.menu,
            {
              left: menuLeft,
              width: menuWidth,
              backgroundColor: colors.background,
              borderColor: colors.chromeButtonBorder,
              transformOrigin: [
                Math.min(Math.max(touch.x - menuLeft, 0), menuWidth),
                layout.menuBelow ? '0%' : '100%',
                0,
              ],
            },
            menuStyle,
          ]}
        >
          {error ? (
            <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text>
          ) : null}
          <View style={[styles.actions, reversed && styles.actionsReversed]}>
            {groups.map((group, index) => (
              <Fragment key={group[0].key}>
                {index > 0 ? (
                  <View style={[styles.divider, { backgroundColor: colors.inputBorder }]} />
                ) : null}
                {group.map((item) => (
                  <ActionButton
                    key={item.key}
                    item={item}
                    width={menuRow.buttonWidth}
                    disabled={pending}
                  />
                ))}
              </Fragment>
            ))}
          </View>
        </Animated.View>
      ) : null}
    </Modal>
  )
}

function CollapsingTimestamp({
  value,
  metrics,
  fontSize,
  style,
  progress,
}: {
  value: string
  metrics: StampMetrics
  fontSize: number
  style: TextStyle
  progress: SharedValue<number>
}) {
  const { slot } = inlineFit(0, fontSize)
  const { width } = metrics
  const slotStyle = useAnimatedStyle(() => ({
    width: interpolate(progress.get(), [0, REFLOW_END], [width, 0], 'clamp'),
  }))
  const fadeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), [0, 0.5], [1, 0], 'clamp'),
  }))
  return (
    <Animated.View style={[{ height: slot }, slotStyle]}>
      <Animated.View
        style={[
          styles.stampClip,
          { top: slot - metrics.baseline, height: metrics.height },
          fadeStyle,
        ]}
      >
        <Text style={[style, { width: Math.ceil(width) + 1 }]} numberOfLines={1}>
          {value}
        </Text>
      </Animated.View>
    </Animated.View>
  )
}

function ActionButton({ item, width, disabled }: { item: Item; width: number; disabled: boolean }) {
  const colors = useTheme()
  const color = item.destructive ? colors.destructive : colors.text
  return (
    <Pressable
      onPress={item.onPress}
      disabled={disabled}
      accessibilityRole="menuitem"
      accessibilityLabel={item.label}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.action,
        { width },
        pressed && { backgroundColor: colors.backgroundSelected },
        disabled && styles.disabled,
      ]}
    >
      {item.icon ? <Icon name={item.icon} size={22} color={color} /> : null}
      {item.text ? (
        <Text style={[styles.actionText, { color }]} numberOfLines={1} maxFontSizeMultiplier={1.2}>
          {item.text}
        </Text>
      ) : null}
    </Pressable>
  )
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(value, max))
}

function measureRow(groups: Item[][], maxWidth: number) {
  const count = groups.reduce((total, group) => total + group.length, 0)
  const chrome = MENU_CHROME + Math.max(groups.length - 1, 0) * DIVIDER_WIDTH
  const buttonWidth =
    count > 0 ? Math.min(BUTTON_SIZE, Math.floor((maxWidth - chrome) / count)) : BUTTON_SIZE
  return { width: count * buttonWidth + chrome, buttonWidth }
}

function placeHorizontally({
  width,
  buttonWidth,
  touchX,
  minLeft,
  maxRight,
  reversed,
}: {
  width: number
  buttonWidth: number
  touchX: number
  minLeft: number
  maxRight: number
  reversed?: boolean
}) {
  const nearCenter = MENU_CHROME / 2 + buttonWidth / 2
  const place = (firstCenter: number) => {
    const left = clamp(touchX - firstCenter, minLeft, maxRight - width)
    return { left, distance: Math.abs(left + firstCenter - touchX) }
  }
  const forward = place(nearCenter)
  const backward = place(width - nearCenter)
  const flip = reversed ?? backward.distance < forward.distance
  return { left: flip ? backward.left : forward.left, reversed: flip }
}

function placeVertically({
  previewStart,
  contentHeight,
  touchY,
  menuHeight,
  gap,
  minTop,
  maxBottom,
}: {
  previewStart: number
  contentHeight: number
  touchY: number
  menuHeight: number
  gap: number
  minTop: number
  maxBottom: number
}) {
  const reserved = menuHeight + gap
  const previewHeight = Math.min(contentHeight, Math.max(maxBottom - minTop - reserved, 48))
  const topWhenBelow = clamp(previewStart, minTop, maxBottom - reserved - previewHeight)
  const topWhenAbove = clamp(previewStart, minTop + reserved, maxBottom - previewHeight)
  const shiftDifference =
    Math.abs(topWhenBelow - previewStart) - Math.abs(topWhenAbove - previewStart)
  const distanceBelow = Math.abs(topWhenBelow + previewHeight - touchY)
  const distanceAbove = Math.abs(touchY - topWhenAbove)
  const menuBelow =
    Math.abs(shiftDifference) < 1
      ? distanceBelow <= distanceAbove + ABOVE_BIAS
      : shiftDifference < 0
  const previewTop = menuBelow ? topWhenBelow : topWhenAbove
  return {
    previewHeight,
    previewTop,
    menuTop: menuBelow ? previewTop + previewHeight + gap : previewTop - reserved,
    menuBelow,
  }
}

const styles = StyleSheet.create({
  preview: {
    position: 'absolute',
    top: 0,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
  },
  previewContent: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  measure: {
    opacity: 0,
  },
  stampMeasure: {
    position: 'absolute',
  },
  stampClip: {
    position: 'absolute',
    left: 0,
    right: 0,
    overflow: 'hidden',
  },
  sentAt: {
    paddingHorizontal: Spacing.three - 4,
    paddingTop: PREVIEW_PADDING,
    fontSize: 12,
  },
  menu: {
    position: 'absolute',
    borderRadius: Shape.extraLarge,
    borderWidth: MENU_BORDER,
    padding: MENU_PADDING,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 12,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  actionsReversed: {
    flexDirection: 'row-reverse',
  },
  action: {
    height: BUTTON_SIZE,
    borderRadius: BUTTON_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: {
    fontSize: 14,
    fontFamily: Fonts.medium,
  },
  disabled: {
    opacity: 0.4,
  },
  divider: {
    width: 1,
    height: BUTTON_SIZE / 2,
    marginHorizontal: Spacing.one,
  },
  error: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 13,
    fontFamily: Fonts.medium,
  },
})
