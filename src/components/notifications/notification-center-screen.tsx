import { memo, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native'
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  LinearTransition,
  SlideInRight,
  SlideOutRight,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { ChannelAvatar } from '@/components/chrome/channel-avatar'
import { SIDEBAR_RAIL_WIDTH, TOP_BAR_HEIGHT } from '@/components/chrome/constants'
import { AVATAR_SIZE, SwipeableNotificationRow } from '@/components/notifications/swipeable-notification-row'
import { ChromeButton } from '@/components/ui/chrome-button'
import { EmptyState } from '@/components/ui/empty-state'
import { SlidingIndicator } from '@/components/ui/sliding-indicator'
import { SnackbarSlot } from '@/components/ui/snackbar'
import { Icon, type IconName } from '@/components/ui/icon'
import { Fonts, PressedOpacity, Radius, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useTheme } from '@/hooks/use-theme'
import { USERNAME_MENTION_RULE_ID } from '@/lib/chat/chat-events'
import {
  formatLiveNotificationText,
  notificationCenter,
  useNotificationCenter,
  type NotificationTab,
  type LiveNotification,
  type PingNotification,
} from '@/lib/notifications/notification-center'
import { getUserAvatar, useUserAvatars } from '@/lib/twitch/user-avatars'
import { showUndoSnackbar } from '@/lib/ui/snackbar'

const OPEN = SlideInRight.duration(260).easing(Easing.out(Easing.cubic))
const CLOSE = SlideOutRight.duration(200).easing(Easing.in(Easing.cubic))
const BUTTON_IN = FadeIn.duration(160)
const BUTTON_OUT = FadeOut.duration(120)
const ROW_LAYOUT = LinearTransition.duration(200)
/** Room under the last row so the floating buttons don't cover it. */
const FLOATING_CLEARANCE = 80
const FLOATING_BUTTON_HEIGHT = 48
/** Padding around, and gap between, the header tabs. */
const TAB_INSET = 3

const dateFormatter = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})

function formatRelativeTime(value: string, now: number) {
  const time = Date.parse(value)
  if (Number.isNaN(time)) return value
  const minutes = Math.floor((now - time) / 60_000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return dateFormatter.format(new Date(time))
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Splits the text around what set the ping off, so it can be highlighted. */
function splitPingMatch(text: string, ruleId: string, pattern: string): [string, string, string] | null {
  if (!pattern) return null
  let regex: RegExp
  try {
    regex =
      ruleId === USERNAME_MENTION_RULE_ID
        ? new RegExp(`@?${escapeRegExp(pattern)}(?![A-Za-z0-9_])`, 'i')
        : new RegExp(pattern, 'i')
  } catch {
    return null
  }
  const match = regex.exec(text)
  if (!match || !match[0]) return null
  return [text.slice(0, match.index), match[0], text.slice(match.index + match[0].length)]
}

/** Keeps "5m ago" fresh while the panel is open. */
function useNow(intervalMs: number) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])
  return now
}


type Tab = 'pings' | 'live'

const TABS: { value: Tab; label: string; icon: IconName }[] = [
  { value: 'pings', label: 'Pings', icon: 'bellBadge' },
  { value: 'live', label: 'Live', icon: 'live' },
]

/** Slim Pings/Live switcher that sits in the header, under the title. */
function HeaderTabs({ value, counts, onChange }: { value: Tab; counts: Record<Tab, number>; onChange: (tab: Tab) => void }) {
  const colors = useTheme()
  return (
    <View
      accessibilityRole="tablist"
      style={[styles.tabs, { backgroundColor: colors.chromeButton, borderColor: colors.chromeButtonBorder }]}>
      <SlidingIndicator
        count={TABS.length}
        index={TABS.findIndex((tab) => tab.value === value)}
        padding={TAB_INSET}
        gap={TAB_INSET}
        radius={Radius.md - 1}
        color={colors.primary}
      />
      {TABS.map((tab) => {
        const selected = tab.value === value
        const color = selected ? colors.primaryForeground : colors.textSecondary
        return (
          <Pressable
            key={tab.value}
            onPress={() => {
              if (!selected) onChange(tab.value)
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={`${tab.label}${countLabel(counts[tab.value])}`}
            style={styles.tab}>
            <Icon name={tab.icon} size={16} color={color} />
            <Text style={[styles.tabLabel, { color }]} numberOfLines={1}>
              {tab.label}
              {counts[tab.value] > 0 ? (
                <Text style={styles.tabCount}>{countLabel(counts[tab.value])}</Text>
              ) : null}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

/** The swipe nudge plays once per app session. */
let swipePeekShown = false

/**
 * The id of the row to nudge: the first one, the first time this session the
 * panel opens with notifications in it. Cleared once the nudge has played, so
 * switching tabs doesn't replay it.
 */
function useSwipePeek(firstId: string | undefined) {
  const [peekId, setPeekId] = useState<string | null>(null)
  useEffect(() => {
    if (swipePeekShown || !firstId) return
    swipePeekShown = true
    const start = setTimeout(() => setPeekId(firstId), 0)
    return () => clearTimeout(start)
  }, [firstId])
  useEffect(() => {
    if (peekId === null) return
    const done = setTimeout(() => setPeekId(null), 1500)
    return () => clearTimeout(done)
  }, [peekId])
  return peekId
}

/** A pill-shaped button that floats over the bottom of the list. */
function FloatingButton({
  icon,
  label,
  tone = 'primary',
  onPress,
}: {
  icon: IconName
  label: string
  tone?: 'primary' | 'destructive'
  onPress: () => void
}) {
  const colors = useTheme()
  const background = tone === 'destructive' ? colors.destructive : colors.primary
  const color = tone === 'destructive' ? '#FFFFFF' : colors.primaryForeground
  return (
    <Animated.View entering={BUTTON_IN} exiting={BUTTON_OUT} layout={ROW_LAYOUT}>
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => [styles.floatingButton, { backgroundColor: background }, pressed && styles.pressed]}>
        <Icon name={icon} size={20} color={color} />
        <Text style={[styles.floatingButtonText, { color }]} numberOfLines={1}>
          {label}
        </Text>
      </Pressable>
    </Animated.View>
  )
}

/** Name, time and body; the row around it handles the avatar and touches. */
function NotificationContent({
  name,
  time,
  subtitle,
  children,
}: {
  name: string
  time: string
  subtitle?: string
  children: ReactNode
}) {
  const colors = useTheme()
  return (
    <>
      <View style={styles.rowTitleLine}>
        <Text style={[styles.rowName, { color: colors.text }]} numberOfLines={1}>
          {name}
        </Text>
        <Text style={[styles.rowTime, { color: colors.textSecondary }]}>{time}</Text>
      </View>
      {subtitle ? (
        <Text style={[styles.rowSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>
          {subtitle}
        </Text>
      ) : null}
      {children}
    </>
  )
}

type RowHandlers = {
  selecting: boolean
  peek?: boolean
  onNavigate: (login: string) => void
  onOpenPing: (login: string, messageId: string) => void
  onToggleSelect: (id: string) => void
  onStartSelect: (id: string) => void
}

const PingRow = memo(function PingRow({
  notification,
  channelLabel,
  avatarUri,
  now,
  selected,
  selecting,
  peek,
  onOpenPing,
  onToggleSelect,
  onStartSelect,
}: RowHandlers & {
  notification: PingNotification
  channelLabel: string
  avatarUri: string | null
  now: number
  selected: boolean
}) {
  const colors = useTheme()
  const unread = notification.readAt === null
  const parts = splitPingMatch(notification.text, notification.ruleId, notification.matchPattern)
  const { id, channelLogin, messageId } = notification
  return (
    <SwipeableNotificationRow
      unread={unread}
      selecting={selecting}
      selected={selected}
      peek={peek}
      avatar={<ChannelAvatar login={notification.userName} uri={avatarUri} size={AVATAR_SIZE} />}
      onPress={() => {
        if (selecting) return onToggleSelect(id)
        notificationCenter.markRead('pings', id)
        onOpenPing(channelLogin, messageId)
      }}
      onLongPress={() => (selecting ? onToggleSelect(id) : onStartSelect(id))}
      onToggleRead={() => (unread ? notificationCenter.markRead('pings', id) : notificationCenter.markUnread('pings', id))}
      onRemove={() => removeWithUndo('pings', [id])}>
      <NotificationContent
        name={notification.displayName}
        time={formatRelativeTime(notification.receivedAt, now)}
        subtitle={`Pinged you in ${channelLabel}`}>
        <Text style={[styles.rowBody, { color: colors.chatMessage }]} numberOfLines={3}>
          {parts ? (
            <>
              {parts[0]}
              <Text style={[styles.match, { backgroundColor: colors.chatMentionHighlight, color: colors.text }]}>
                {parts[1]}
              </Text>
              {parts[2]}
            </>
          ) : (
            notification.text
          )}
        </Text>
      </NotificationContent>
    </SwipeableNotificationRow>
  )
})

const LiveRow = memo(function LiveRow({
  notification,
  channelLabel,
  profileImageUrl,
  now,
  selected,
  selecting,
  peek,
  onNavigate,
  onToggleSelect,
  onStartSelect,
}: RowHandlers & {
  notification: LiveNotification
  channelLabel: string
  profileImageUrl?: string
  now: number
  selected: boolean
}) {
  const colors = useTheme()
  const unread = notification.readAt === null
  const { id, channelLogin } = notification
  return (
    <SwipeableNotificationRow
      unread={unread}
      selecting={selecting}
      selected={selected}
      peek={peek}
      avatar={<ChannelAvatar login={channelLogin} uri={profileImageUrl} size={AVATAR_SIZE} />}
      onPress={() => (selecting ? onToggleSelect(id) : onNavigate(channelLogin))}
      onLongPress={() => (selecting ? onToggleSelect(id) : onStartSelect(id))}
      onToggleRead={() => (unread ? notificationCenter.markRead('live', id) : notificationCenter.markUnread('live', id))}
      onRemove={() => removeWithUndo('live', [id])}>
      <NotificationContent
        name={channelLabel}
        time={formatRelativeTime(notification.wentLiveAt, now)}>
        <Text style={[styles.rowBody, { color: colors.chatMessage }]} numberOfLines={2}>
          {formatLiveNotificationText(notification.gameName ?? '', notification.title)}
        </Text>
      </NotificationContent>
    </SwipeableNotificationRow>
  )
})

/** Deletes notifications and offers to put them back. */
function removeWithUndo(tab: NotificationTab, ids: string[]) {
  const removed = notificationCenter.dismissMany(tab, ids)
  if (removed.length === 0) return
  const message = removed.length === 1 ? 'Notification deleted' : `${removed.length} notifications deleted`
  showUndoSnackbar(message, () => notificationCenter.restore(tab, removed), 'delete')
}

function countLabel(count: number) {
  return count > 0 ? ` (${count > 99 ? '99+' : count})` : ''
}

/**
 * Peepochat's notification center, reworked for touch: pings and go-lives in
 * tabs, swipe a row left to mark it read or right to delete it, hold one to
 * select several.
 * Pings found in chat history sit in the ping list, already read. Slides in
 * from the right, over the app shell.
 */
export function NotificationCenterScreen({
  visible,
  onClose,
  onNavigate,
  onOpenPing,
}: {
  visible: boolean
  onClose: () => void
  onNavigate: (login: string) => void
  /** Opens a ping's channel, scrolled to the message. */
  onOpenPing: (login: string, messageId: string) => void
}) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const { account, channels, config } = usePeepochat()
  const center = useNotificationCenter()
  const [tab, setTab] = useState<Tab>('pings')
  // null when not selecting.
  const [selection, setSelection] = useState<ReadonlySet<string> | null>(null)

  // Live tab shows when live notifications can happen, or there are some to see.
  const liveEnabled =
    config.highlights.livePushNotificationsEnabled ||
    channels.some((channel) => channel.liveNotifications) ||
    center.liveNotifications.length > 0
  const activeTab = liveEnabled ? tab : 'pings'
  const items: (PingNotification | LiveNotification)[] =
    activeTab === 'live' ? center.liveNotifications : center.pingNotifications

  // Drop selected rows that are gone (removed, or pushed out by newer ones).
  const selected = useMemo(() => {
    if (!selection) return null
    const ids = new Set<string>()
    for (const item of items) if (selection.has(item.id)) ids.add(item.id)
    return ids
  }, [items, selection])
  const selecting = selected !== null && selected.size > 0

  const exitSelection = useCallback(() => setSelection(null), [])
  const changeTab = useCallback((next: Tab) => {
    setSelection(null)
    setTab(next)
  }, [])

  // Closing the panel ends selecting.
  if (!visible && selection !== null) setSelection(null)

  useEffect(() => {
    if (!visible) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (selecting) exitSelection()
      else onClose()
      return true
    })
    return () => subscription.remove()
  }, [exitSelection, onClose, selecting, visible])

  if (!visible) return null

  const allSelected = selecting && selected.size === items.length

  return (
    <Animated.View entering={OPEN} exiting={CLOSE} style={[styles.overlay, { backgroundColor: colors.chatBackground }]}>
      <View
        style={[styles.header, { backgroundColor: colors.sidebar, borderBottomColor: colors.divider, paddingTop: insets.top }]}>
        <View style={styles.headerRow}>
          {selecting ? (
            <>
              <View style={styles.slot}>
                <ChromeButton icon="close" label="Stop selecting" onPress={exitSelection} />
              </View>
              <Text style={[styles.title, { color: colors.text }]} numberOfLines={1} accessibilityLiveRegion="polite">
                {selected.size} selected
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={allSelected ? 'Deselect all' : 'Select all'}
                hitSlop={8}
                onPress={() => setSelection(allSelected ? null : new Set(items.map((item) => item.id)))}
                style={({ pressed }) => [styles.textButton, pressed && { backgroundColor: colors.backgroundSelected }]}>
                <Text style={[styles.textButtonLabel, { color: colors.primary }]}>
                  {allSelected ? 'Deselect all' : 'Select all'}
                </Text>
              </Pressable>
            </>
          ) : (
            <>
              <View style={styles.titleInset} />
              <Text style={[styles.title, { color: colors.text }]} numberOfLines={1} accessibilityRole="header">
                Notifications
              </Text>
              <View style={styles.slot}>
                <ChromeButton icon="close" label="Close notifications" onPress={onClose} />
              </View>
            </>
          )}
        </View>
        {liveEnabled ? (
          <View style={styles.tabsRow}>
            <HeaderTabs
              value={activeTab}
              counts={{ pings: center.pingCount, live: center.liveCount }}
              onChange={changeTab}
            />
          </View>
        ) : null}
      </View>

      <NotificationBody
        center={center}
        tab={activeTab}
        selected={selected}
        bottomInset={insets.bottom}
        account={account}
        channels={channels}
        onSelectionChange={setSelection}
        onNavigate={onNavigate}
        onOpenPing={onOpenPing}
      />
    </Animated.View>
  )
}

function NotificationBody({
  center,
  tab,
  selected,
  bottomInset,
  account,
  channels,
  onSelectionChange,
  onNavigate,
  onOpenPing,
}: {
  center: ReturnType<typeof useNotificationCenter>
  tab: Tab
  selected: ReadonlySet<string> | null
  bottomInset: number
  account: ReturnType<typeof usePeepochat>['account']
  channels: ReturnType<typeof usePeepochat>['channels']
  onSelectionChange: (next: ReadonlySet<string> | null) => void
  onNavigate: (login: string) => void
  onOpenPing: (login: string, messageId: string) => void
}) {
  const now = useNow(30_000)
  const { pingNotifications, liveNotifications } = center
  const selecting = selected !== null && selected.size > 0

  const channelMeta = useMemo(() => {
    const map = new Map<string, { label: string; profileImageUrl?: string }>()
    for (const channel of channels) {
      map.set(channel.login, { label: channel.displayName || channel.login, profileImageUrl: channel.profileImageUrl })
    }
    return map
  }, [channels])
  const label = (login: string) => channelMeta.get(login)?.label ?? login

  const senders = useMemo(() => {
    const logins = new Set<string>()
    for (const entry of pingNotifications) logins.add(entry.userName)
    return [...logins].sort()
  }, [pingNotifications])
  // Re-renders the rows when pictures arrive.
  const avatarsVersion = useUserAvatars(senders, account)

  const onStartSelect = useCallback((id: string) => onSelectionChange(new Set([id])), [onSelectionChange])
  const onToggleSelect = useCallback(
    (id: string) => {
      const next = new Set(selected ?? [])
      if (next.has(id)) next.delete(id)
      else next.add(id)
      // Deselecting the last one leaves selection mode.
      onSelectionChange(next.size > 0 ? next : null)
    },
    [onSelectionChange, selected]
  )

  const items: (PingNotification | LiveNotification)[] = tab === 'live' ? liveNotifications : pingNotifications
  const unreadCount = tab === 'live' ? center.liveCount : center.pingCount
  const selectedItems = selecting ? items.filter((item) => selected.has(item.id)) : []
  // Mark read if any selected are unread; otherwise offer to mark them unread.
  const selectionHasUnread = selectedItems.some((item) => item.readAt === null)

  const peekId = useSwipePeek(items[0]?.id)

  const handlers = { selecting, onNavigate, onOpenPing, onToggleSelect, onStartSelect }
  const extraData = `${now}:${avatarsVersion}:${channelMeta.size}:${selecting}:${selected ? [...selected].join(',') : ''}:${peekId}`
  const listPadding = { paddingBottom: bottomInset + FLOATING_CLEARANCE }

  const list =
    tab === 'live' ? (
      <Animated.FlatList
        key="live"
        data={liveNotifications}
        keyExtractor={(item) => item.id}
        extraData={extraData}
        itemLayoutAnimation={ROW_LAYOUT}
        renderItem={({ item }) => (
          <LiveRow
            {...handlers}
            notification={item}
            channelLabel={label(item.channelLogin)}
            profileImageUrl={channelMeta.get(item.channelLogin)?.profileImageUrl}
            now={now}
            selected={selected?.has(item.id) ?? false}
            peek={item.id === peekId}
          />
        )}
        ListEmptyComponent={<EmptyState icon="live" message="No live notifications yet." />}
        contentContainerStyle={liveNotifications.length === 0 ? styles.emptyContainer : listPadding}
        style={styles.list}
      />
    ) : (
      <Animated.FlatList
        key="pings"
        data={pingNotifications}
        keyExtractor={(item) => item.id}
        extraData={extraData}
        itemLayoutAnimation={ROW_LAYOUT}
        renderItem={({ item }) => (
          <PingRow
            {...handlers}
            notification={item}
            channelLabel={label(item.channelLogin)}
            avatarUri={getUserAvatar(item.userName)}
            now={now}
            selected={selected?.has(item.id) ?? false}
            peek={item.id === peekId}
          />
        )}
        ListEmptyComponent={<EmptyState icon="bell" message="No ping notifications yet." />}
        contentContainerStyle={pingNotifications.length === 0 ? styles.emptyContainer : listPadding}
        style={styles.list}
      />
    )

  const ids = selectedItems.map((item) => item.id)

  return (
    <View style={styles.body}>
      {list}

      {/* Always above the floating buttons' row, so it doesn't jump when they come and go. */}
      <SnackbarSlot bottom={bottomInset + Spacing.three + FLOATING_BUTTON_HEIGHT + Spacing.two} />

      <View pointerEvents="box-none" style={[styles.floating, { bottom: bottomInset + Spacing.three }]}>
        {selecting ? (
          <>
            <FloatingButton
              key="selection-read"
              icon={selectionHasUnread ? 'markRead' : 'undo'}
              label={selectionHasUnread ? 'Mark read' : 'Mark unread'}
              onPress={() => {
                notificationCenter.setManyRead(tab, ids, selectionHasUnread)
                onSelectionChange(null)
              }}
            />
            <FloatingButton
              key="selection-delete"
              icon="delete"
              label="Delete"
              tone="destructive"
              onPress={() => {
                removeWithUndo(tab, ids)
                onSelectionChange(null)
              }}
            />
          </>
        ) : unreadCount > 0 ? (
          <FloatingButton
            key="all-read"
            icon="markRead"
            label="Mark all read"
            onPress={() => notificationCenter.markAllRead(tab)}
          />
        ) : null}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 10,
    elevation: 10,
  },
  header: {
    borderBottomWidth: 1,
  },
  headerRow: {
    height: TOP_BAR_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
  },
  titleInset: {
    width: Spacing.four,
  },
  title: {
    flex: 1,
    fontSize: 20,
    fontFamily: Fonts.bold,
  },
  slot: {
    width: SIDEBAR_RAIL_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textButton: {
    height: 40,
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
    marginRight: Spacing.two,
    borderRadius: Radius.md,
  },
  textButtonLabel: {
    fontSize: 15,
    fontFamily: Fonts.semiBold,
  },
  body: {
    flex: 1,
  },
  tabsRow: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two + 2,
  },
  tabs: {
    flexDirection: 'row',
    padding: TAB_INSET,
    gap: TAB_INSET,
    borderRadius: Radius.md + 2,
    borderWidth: 1,
  },
  tab: {
    flex: 1,
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one + 2,
    borderRadius: Radius.md - 1,
  },
  tabLabel: {
    fontSize: 14,
    fontFamily: Fonts.medium,
  },
  tabCount: {
    fontVariant: ['tabular-nums'],
  },
  floating: {
    position: 'absolute',
    left: Spacing.three,
    right: Spacing.three,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: Spacing.two,
  },
  floatingButton: {
    height: FLOATING_BUTTON_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.four,
    borderRadius: 24,
    shadowColor: '#000000',
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  pressed: {
    opacity: PressedOpacity.filled,
  },
  floatingButtonText: {
    fontSize: 15,
    fontFamily: Fonts.semiBold,
  },
  list: {
    flex: 1,
  },
  emptyContainer: {
    flexGrow: 1,
  },
  rowTitleLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  rowName: {
    flexShrink: 1,
    fontSize: 15,
    fontFamily: Fonts.semiBold,
  },
  rowTime: {
    fontSize: 12,
    fontFamily: Fonts.regular,
  },
  rowSubtitle: {
    marginTop: 1,
    fontSize: 12,
    fontFamily: Fonts.regular,
  },
  rowBody: {
    marginTop: Spacing.one + 2,
    fontSize: 14,
    lineHeight: 20,
    fontFamily: Fonts.regular,
  },
  match: {
    fontFamily: Fonts.semiBold,
  },
})
