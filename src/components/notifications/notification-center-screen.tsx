import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react'
import { BackHandler, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import Animated, {
  FadeIn,
  FadeOut,
  LinearTransition,
  type SharedValue,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { ChannelAvatar } from '@/components/chrome/channel-avatar'
import { SIDEBAR_RAIL_WIDTH, TOP_BAR_HEIGHT } from '@/components/chrome/constants'
import {
  AVATAR_SIZE,
  SwipeableNotificationRow,
} from '@/components/notifications/swipeable-notification-row'
import { ChromeButton } from '@/components/ui/chrome-button'
import { EmptyState } from '@/components/ui/empty-state'
import { SidePanel, useSidePanelSettled } from '@/components/ui/side-panel'
import { SlidingIndicator } from '@/components/ui/sliding-indicator'
import { SnackbarSlot } from '@/components/ui/snackbar'
import { Icon, type IconName } from '@/components/ui/icon'
import { MorphPressable } from '@/components/ui/morph-pressable'
import { Fonts, PressedOpacity, Shape, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useBottomInset } from '@/hooks/use-bottom-inset'
import { useTheme } from '@/hooks/use-theme'
import { selectionHaptic } from '@/lib/ui/haptics'
import { USERNAME_MENTION_RULE_ID } from '@/lib/chat/chat-events'
import { findLoginMention } from '@/lib/chat/message-tokens'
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

const BUTTON_IN = FadeIn.duration(160)
const BUTTON_OUT = FadeOut.duration(120)
const ROW_LAYOUT = LinearTransition.duration(200)
const FLOATING_CLEARANCE = 88
const FLOATING_BUTTON_HEIGHT = 56
const ESTIMATED_ROW_HEIGHT = 92
const ROWS_PER_BATCH = 5
const SETTLED_WINDOW_SIZE = 5
const TAB_INSET = 3
const TAB_HEIGHT = 36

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

function splitPingMatch(
  text: string,
  ruleId: string,
  pattern: string,
): [string, string, string] | null {
  if (!pattern) return null
  if (ruleId === USERNAME_MENTION_RULE_ID) {
    const match = findLoginMention(text, pattern)
    return match
      ? [text.slice(0, match.start), text.slice(match.start, match.end), text.slice(match.end)]
      : null
  }
  let regex: RegExp
  try {
    regex = new RegExp(pattern, 'i')
  } catch {
    return null
  }
  const match = regex.exec(text)
  if (!match || !match[0]) return null
  return [text.slice(0, match.index), match[0], text.slice(match.index + match[0].length)]
}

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

function HeaderTabs({
  value,
  counts,
  onChange,
}: {
  value: Tab
  counts: Record<Tab, number>
  onChange: (tab: Tab) => void
}) {
  const colors = useTheme()
  return (
    <View
      accessibilityRole="tablist"
      style={[
        styles.tabs,
        { backgroundColor: colors.chromeButton, borderColor: colors.chromeButtonBorder },
      ]}
    >
      <SlidingIndicator
        count={TABS.length}
        index={TABS.findIndex((tab) => tab.value === value)}
        padding={TAB_INSET}
        gap={TAB_INSET}
        radius={TAB_HEIGHT / 2}
        color={colors.primary}
      />
      {TABS.map((tab) => {
        const selected = tab.value === value
        const color = selected ? colors.primaryForeground : colors.textSecondary
        return (
          <Pressable
            key={tab.value}
            onPress={() => {
              if (selected) return
              selectionHaptic()
              onChange(tab.value)
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={`${tab.label}${countLabel(counts[tab.value])}`}
            style={styles.tab}
          >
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

let swipePeekShown = false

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
      <MorphPressable
        accessibilityRole="button"
        onPress={onPress}
        radius={Shape.large}
        pressedRadius={Shape.small}
        style={({ pressed }) => [
          styles.floatingButton,
          { backgroundColor: background },
          pressed && styles.pressed,
        ]}
      >
        <Icon name={icon} size={20} color={color} />
        <Text style={[styles.floatingButtonText, { color }]} numberOfLines={1}>
          {label}
        </Text>
      </MorphPressable>
    </Animated.View>
  )
}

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
      onToggleRead={() =>
        unread
          ? notificationCenter.markRead('pings', id)
          : notificationCenter.markUnread('pings', id)
      }
      onRemove={() => removeWithUndo('pings', [id])}
    >
      <NotificationContent
        name={notification.displayName}
        time={formatRelativeTime(notification.receivedAt, now)}
        subtitle={`Pinged you in ${channelLabel}`}
      >
        <Text style={[styles.rowBody, { color: colors.chatMessage }]} numberOfLines={3}>
          {parts ? (
            <>
              {parts[0]}
              <Text
                style={[
                  styles.match,
                  { backgroundColor: colors.chatMentionHighlight, color: colors.text },
                ]}
              >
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
      onToggleRead={() =>
        unread ? notificationCenter.markRead('live', id) : notificationCenter.markUnread('live', id)
      }
      onRemove={() => removeWithUndo('live', [id])}
    >
      <NotificationContent
        name={channelLabel}
        time={formatRelativeTime(notification.wentLiveAt, now)}
      >
        <Text style={[styles.rowBody, { color: colors.chatMessage }]} numberOfLines={2}>
          {formatLiveNotificationText(notification.gameName ?? '', notification.title)}
        </Text>
      </NotificationContent>
    </SwipeableNotificationRow>
  )
})

function removeWithUndo(tab: NotificationTab, ids: string[]) {
  const removed = notificationCenter.dismissMany(tab, ids)
  if (removed.length === 0) return
  const message =
    removed.length === 1 ? 'Notification deleted' : `${removed.length} notifications deleted`
  showUndoSnackbar(message, () => notificationCenter.restore(tab, removed), 'delete')
}

function countLabel(count: number) {
  return count > 0 ? ` (${count > 99 ? '99+' : count})` : ''
}

export function NotificationCenterScreen({
  visible,
  drag,
  animateIn,
  onClose,
  onNavigate,
  onOpenPing,
}: {
  visible: boolean
  drag: SharedValue<number>
  animateIn: boolean
  onClose: () => void
  onNavigate: (login: string) => void
  onOpenPing: (login: string, messageId: string) => void
}) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const bottomInset = useBottomInset()
  const { account, channels, config } = usePeepochat()
  const center = useNotificationCenter()
  const [tab, setTab] = useState<Tab>('pings')
  const [selection, setSelection] = useState<ReadonlySet<string> | null>(null)

  const liveEnabled =
    config.highlights.livePushNotificationsEnabled ||
    channels.some((channel) => channel.liveNotifications) ||
    center.liveNotifications.length > 0
  const activeTab = liveEnabled ? tab : 'pings'
  const items: (PingNotification | LiveNotification)[] =
    activeTab === 'live' ? center.liveNotifications : center.pingNotifications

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

  const [wasVisible, setWasVisible] = useState(visible)
  if (visible !== wasVisible) {
    setWasVisible(visible)
    if (visible) setSelection(null)
  }

  useEffect(() => {
    if (!visible) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (selecting) exitSelection()
      else onClose()
      return true
    })
    return () => subscription.remove()
  }, [exitSelection, onClose, selecting, visible])

  const allSelected = selecting && selected.size === items.length

  return (
    <SidePanel
      visible={visible}
      onClose={onClose}
      closeLabel="Close notifications"
      drag={drag}
      animateIn={animateIn}
    >
      <View
        style={[
          styles.header,
          {
            backgroundColor: colors.sidebar,
            borderBottomColor: colors.divider,
            paddingTop: insets.top,
          },
        ]}
      >
        <View style={styles.headerRow}>
          {selecting ? (
            <>
              <View style={styles.slot}>
                <ChromeButton icon="close" label="Stop selecting" onPress={exitSelection} />
              </View>
              <Text
                style={[styles.title, { color: colors.text }]}
                numberOfLines={1}
                accessibilityLiveRegion="polite"
              >
                {selected.size} selected
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={allSelected ? 'Deselect all' : 'Select all'}
                hitSlop={8}
                onPress={() =>
                  setSelection(allSelected ? null : new Set(items.map((item) => item.id)))
                }
                style={({ pressed }) => [
                  styles.textButton,
                  pressed && { backgroundColor: colors.backgroundSelected },
                ]}
              >
                <Text style={[styles.textButtonLabel, { color: colors.chatLink }]}>
                  {allSelected ? 'Deselect all' : 'Select all'}
                </Text>
              </Pressable>
            </>
          ) : (
            <>
              <View style={styles.titleInset} />
              <Text
                style={[styles.title, { color: colors.text }]}
                numberOfLines={1}
                accessibilityRole="header"
              >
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
        liveEnabled={liveEnabled}
        selected={selected}
        bottomInset={bottomInset}
        account={account}
        channels={channels}
        onSelectionChange={setSelection}
        onNavigate={onNavigate}
        onOpenPing={onOpenPing}
      />
    </SidePanel>
  )
}

type ChannelMeta = ReadonlyMap<string, { label: string; profileImageUrl?: string }>

type ListProps<T> = RowHandlers & {
  items: T[]
  active: boolean
  selected: ReadonlySet<string> | null
  peekId: string | null
  channelMeta: ChannelMeta
  now: number
  bottomInset: number
  initialRows: number
  windowSize: number
}

function listExtraData({
  now,
  channelMeta,
  selecting,
  selected,
  peekId,
}: Pick<ListProps<never>, 'now' | 'channelMeta' | 'selecting' | 'selected' | 'peekId'>) {
  return `${now}:${channelMeta.size}:${selecting}:${selected ? [...selected].join(',') : ''}:${peekId}`
}

function ListPane({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <View
      collapsable={false}
      pointerEvents={active ? 'auto' : 'none'}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
      accessibilityElementsHidden={!active}
      style={[StyleSheet.absoluteFill, !active && styles.hiddenPane]}
    >
      {children}
    </View>
  )
}

function PingList({
  items,
  active,
  selected,
  peekId,
  channelMeta,
  avatarsVersion,
  now,
  bottomInset,
  initialRows,
  windowSize,
  ...handlers
}: ListProps<PingNotification> & { avatarsVersion: number }) {
  const extraData = `${avatarsVersion}:${listExtraData({ now, channelMeta, selecting: handlers.selecting, selected, peekId })}`
  return (
    <ListPane active={active}>
      <Animated.FlatList
        data={items}
        keyExtractor={(item) => item.id}
        extraData={extraData}
        itemLayoutAnimation={ROW_LAYOUT}
        initialNumToRender={initialRows}
        maxToRenderPerBatch={ROWS_PER_BATCH}
        windowSize={windowSize}
        renderItem={({ item }) => (
          <PingRow
            {...handlers}
            notification={item}
            channelLabel={channelMeta.get(item.channelLogin)?.label ?? item.channelLogin}
            avatarUri={getUserAvatar(item.userName)}
            now={now}
            selected={selected?.has(item.id) ?? false}
            peek={item.id === peekId}
          />
        )}
        ListEmptyComponent={<EmptyState icon="bell" message="No ping notifications yet." />}
        contentContainerStyle={
          items.length === 0
            ? styles.emptyContainer
            : { paddingBottom: bottomInset + FLOATING_CLEARANCE }
        }
        style={styles.list}
      />
    </ListPane>
  )
}

function LiveList({
  items,
  active,
  selected,
  peekId,
  channelMeta,
  now,
  bottomInset,
  initialRows,
  windowSize,
  ...handlers
}: ListProps<LiveNotification>) {
  const extraData = listExtraData({
    now,
    channelMeta,
    selecting: handlers.selecting,
    selected,
    peekId,
  })
  return (
    <ListPane active={active}>
      <Animated.FlatList
        data={items}
        keyExtractor={(item) => item.id}
        extraData={extraData}
        itemLayoutAnimation={ROW_LAYOUT}
        initialNumToRender={initialRows}
        maxToRenderPerBatch={ROWS_PER_BATCH}
        windowSize={windowSize}
        renderItem={({ item }) => (
          <LiveRow
            {...handlers}
            notification={item}
            channelLabel={channelMeta.get(item.channelLogin)?.label ?? item.channelLogin}
            profileImageUrl={channelMeta.get(item.channelLogin)?.profileImageUrl}
            now={now}
            selected={selected?.has(item.id) ?? false}
            peek={item.id === peekId}
          />
        )}
        ListEmptyComponent={<EmptyState icon="live" message="No live notifications yet." />}
        contentContainerStyle={
          items.length === 0
            ? styles.emptyContainer
            : { paddingBottom: bottomInset + FLOATING_CLEARANCE }
        }
        style={styles.list}
      />
    </ListPane>
  )
}

function NotificationBody({
  center,
  tab: requestedTab,
  liveEnabled,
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
  liveEnabled: boolean
  selected: ReadonlySet<string> | null
  bottomInset: number
  account: ReturnType<typeof usePeepochat>['account']
  channels: ReturnType<typeof usePeepochat>['channels']
  onSelectionChange: Dispatch<SetStateAction<ReadonlySet<string> | null>>
  onNavigate: (login: string) => void
  onOpenPing: (login: string, messageId: string) => void
}) {
  const now = useNow(30_000)
  const { height } = useWindowDimensions()
  const settled = useSidePanelSettled()
  const deferredTab = useDeferredValue(requestedTab)
  const tab = liveEnabled ? deferredTab : 'pings'
  const bothMounted = useDeferredValue(settled)
  const [expanded, setExpanded] = useState<Record<Tab, boolean>>({ pings: false, live: false })
  if (settled && !expanded[tab]) setExpanded({ ...expanded, [tab]: true })
  const { pingNotifications, liveNotifications } = center
  const selecting = selected !== null && selected.size > 0

  const channelMeta = useMemo(() => {
    const map = new Map<string, { label: string; profileImageUrl?: string }>()
    for (const channel of channels) {
      map.set(channel.login, {
        label: channel.displayName || channel.login,
        profileImageUrl: channel.profileImageUrl,
      })
    }
    return map
  }, [channels])

  const senders = useMemo(() => {
    const logins = new Set<string>()
    for (const entry of pingNotifications) logins.add(entry.userName)
    return [...logins].sort()
  }, [pingNotifications])
  const avatarsVersion = useUserAvatars(senders, account)

  const onStartSelect = useCallback(
    (id: string) => onSelectionChange(new Set([id])),
    [onSelectionChange],
  )
  const onToggleSelect = useCallback(
    (id: string) =>
      onSelectionChange((current) => {
        const next = new Set(current ?? [])
        if (next.has(id)) next.delete(id)
        else next.add(id)
        return next.size > 0 ? next : null
      }),
    [onSelectionChange],
  )

  const items: (PingNotification | LiveNotification)[] =
    tab === 'live' ? liveNotifications : pingNotifications
  const unreadCount = tab === 'live' ? center.liveCount : center.pingCount
  const selectedItems = selecting ? items.filter((item) => selected.has(item.id)) : []
  const selectionHasUnread = selectedItems.some((item) => item.readAt === null)

  const peekId = useSwipePeek(settled ? items[0]?.id : undefined)

  const listProps = (listTab: Tab) => {
    const active = listTab === tab
    return {
      active,
      selecting: active && selecting,
      selected: active ? selected : null,
      peekId: active ? peekId : null,
      windowSize: expanded[listTab] ? SETTLED_WINDOW_SIZE : 1,
      initialRows: Math.ceil(height / ESTIMATED_ROW_HEIGHT),
      channelMeta,
      now,
      bottomInset,
      onNavigate,
      onOpenPing,
      onToggleSelect,
      onStartSelect,
    }
  }

  const ids = selectedItems.map((item) => item.id)

  return (
    <View style={styles.body}>
      <View style={styles.list}>
        {tab === 'pings' || bothMounted ? (
          <PingList
            {...listProps('pings')}
            items={pingNotifications}
            avatarsVersion={avatarsVersion}
          />
        ) : null}
        {tab === 'live' || (liveEnabled && bothMounted) ? (
          <LiveList {...listProps('live')} items={liveNotifications} />
        ) : null}
      </View>

      <SnackbarSlot bottom={bottomInset + Spacing.three + FLOATING_BUTTON_HEIGHT + Spacing.two} />

      <View
        pointerEvents="box-none"
        style={[styles.floating, { bottom: bottomInset + Spacing.three }]}
      >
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
    borderRadius: 20,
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
    borderRadius: TAB_HEIGHT / 2 + TAB_INSET + 1,
    borderWidth: 1,
  },
  tab: {
    flex: 1,
    height: TAB_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one + 2,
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
    paddingHorizontal: Spacing.four - 4,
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
  hiddenPane: {
    opacity: 0,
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
