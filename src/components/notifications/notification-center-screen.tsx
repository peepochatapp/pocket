import { memo, useEffect, useMemo, useState, type ReactNode } from 'react'
import { BackHandler, FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import Animated, { Easing, SlideInRight, SlideOutRight } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { ChannelAvatar } from '@/components/chrome/channel-avatar'
import { SIDEBAR_RAIL_WIDTH, TOP_BAR_BUTTON_SIZE, TOP_BAR_HEIGHT } from '@/components/chrome/constants'
import { Icon, type IconName } from '@/components/ui/icon'
import { Fonts, Radius, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useTheme } from '@/hooks/use-theme'
import { USERNAME_MENTION_RULE_ID } from '@/lib/chat/chat-events'
import {
  formatLiveNotificationText,
  notificationCenter,
  useNotificationCenter,
  type LiveNotification,
  type NotificationTab,
  type PingNotification,
} from '@/lib/notifications/notification-center'
import { getUserAvatar, useUserAvatars } from '@/lib/twitch/user-avatars'

const OPEN = SlideInRight.duration(260).easing(Easing.out(Easing.cubic))
const CLOSE = SlideOutRight.duration(200).easing(Easing.in(Easing.cubic))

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

function HeaderButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const colors = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [
        styles.headerButton,
        {
          backgroundColor: pressed ? colors.backgroundSelected : colors.chromeButton,
          borderColor: colors.chromeButtonBorder,
        },
      ]}>
      <Icon name={icon} size={22} color={colors.text} />
    </Pressable>
  )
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
            style={[styles.tab, selected && { backgroundColor: colors.primary }]}>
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

function SmallButton({
  icon,
  label,
  disabled = false,
  onPress,
}: {
  icon: IconName
  label: string
  disabled?: boolean
  onPress: () => void
}) {
  const colors = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.smallButton,
        { borderColor: colors.cardBorder, backgroundColor: pressed ? colors.backgroundSelected : colors.card },
        disabled && styles.disabled,
      ]}>
      <Icon name={icon} size={16} color={colors.text} />
      <Text style={[styles.smallButtonText, { color: colors.text }]}>{label}</Text>
    </Pressable>
  )
}

function RowActions({ unread, onToggleRead, onRemove }: { unread: boolean; onToggleRead: () => void; onRemove: () => void }) {
  const colors = useTheme()
  return (
    <View style={styles.rowActions}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={unread ? 'Mark as read' : 'Mark as unread'}
        hitSlop={4}
        onPress={onToggleRead}
        style={({ pressed }) => [styles.rowAction, pressed && { backgroundColor: colors.backgroundSelected }]}>
        <Icon name={unread ? 'check' : 'undo'} size={18} color={colors.textSecondary} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Remove from history"
        hitSlop={4}
        onPress={onRemove}
        style={({ pressed }) => [styles.rowAction, pressed && { backgroundColor: colors.backgroundSelected }]}>
        <Icon name="delete" size={18} color={colors.textSecondary} />
      </Pressable>
    </View>
  )
}

function NotificationRow({
  unread,
  avatar,
  name,
  time,
  subtitle,
  children,
  onPress,
  onToggleRead,
  onRemove,
}: {
  unread: boolean
  avatar: ReactNode
  name: string
  time: string
  subtitle?: string
  children: ReactNode
  onPress: () => void
  onToggleRead: () => void
  onRemove: () => void
}) {
  const colors = useTheme()
  return (
    <View style={[styles.row, { borderBottomColor: colors.divider }, !unread && styles.read]}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityHint="Opens the channel"
        style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}>
        {avatar}
        <View style={styles.rowText}>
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
        </View>
      </Pressable>
      <RowActions unread={unread} onToggleRead={onToggleRead} onRemove={onRemove} />
    </View>
  )
}

const PingRow = memo(function PingRow({
  notification,
  tab,
  channelLabel,
  avatarUri,
  now,
  onNavigate,
}: {
  notification: PingNotification
  tab: 'pings' | 'missed'
  channelLabel: string
  avatarUri: string | null
  now: number
  onNavigate: (login: string) => void
}) {
  const colors = useTheme()
  const unread = notification.readAt === null
  const parts = splitPingMatch(notification.text, notification.ruleId, notification.matchPattern)
  return (
    <NotificationRow
      unread={unread}
      avatar={<ChannelAvatar login={notification.userName} uri={avatarUri} size={38} />}
      name={notification.displayName}
      time={formatRelativeTime(notification.receivedAt, now)}
      subtitle={`Pinged you in ${channelLabel}`}
      onPress={() => onNavigate(notification.channelLogin)}
      onToggleRead={() =>
        unread ? notificationCenter.markRead(tab, notification.id) : notificationCenter.markUnread(tab, notification.id)
      }
      onRemove={() => notificationCenter.dismiss(tab, notification.id)}>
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
    </NotificationRow>
  )
})

const LiveRow = memo(function LiveRow({
  notification,
  channelLabel,
  profileImageUrl,
  now,
  onNavigate,
}: {
  notification: LiveNotification
  channelLabel: string
  profileImageUrl?: string
  now: number
  onNavigate: (login: string) => void
}) {
  const colors = useTheme()
  const unread = notification.readAt === null
  return (
    <NotificationRow
      unread={unread}
      avatar={<ChannelAvatar login={notification.channelLogin} uri={profileImageUrl} size={38} />}
      name={channelLabel}
      time={formatRelativeTime(notification.wentLiveAt, now)}
      onPress={() => onNavigate(notification.channelLogin)}
      onToggleRead={() =>
        unread
          ? notificationCenter.markRead('live', notification.id)
          : notificationCenter.markUnread('live', notification.id)
      }
      onRemove={() => notificationCenter.dismiss('live', notification.id)}>
      <Text style={[styles.rowBody, { color: colors.chatMessage }]} numberOfLines={2}>
        {formatLiveNotificationText(notification.gameName ?? '', notification.title)}
      </Text>
    </NotificationRow>
  )
})

function EmptyState({ message }: { message: string }) {
  const colors = useTheme()
  return (
    <View style={styles.empty}>
      <View style={[styles.emptyIcon, { backgroundColor: colors.backgroundElement }]}>
        <Icon name="bell" size={20} color={colors.textSecondary} />
      </View>
      <Text style={[styles.emptyText, { color: colors.textSecondary }]}>{message}</Text>
    </View>
  )
}

function countLabel(count: number) {
  return count > 0 ? ` (${count > 99 ? '99+' : count})` : ''
}

/**
 * Peepochat's notification center: pings and go-lives, with missed pings
 * (found in chat history) tucked into a section at the bottom. Slides in from
 * the right, over the app shell.
 */
export function NotificationCenterScreen({
  visible,
  onClose,
  onNavigate,
}: {
  visible: boolean
  onClose: () => void
  onNavigate: (login: string) => void
}) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const window = useWindowDimensions()
  const { account, channels, config } = usePeepochat()
  const center = useNotificationCenter()
  const [tab, setTab] = useState<Tab>('pings')
  const [missedOpen, setMissedOpen] = useState(false)

  // Live tab shows when live notifications can happen, or there are some to see.
  const liveEnabled =
    config.highlights.livePushNotificationsEnabled ||
    channels.some((channel) => channel.liveNotifications) ||
    center.liveNotifications.length > 0
  const activeTab = liveEnabled ? tab : 'pings'

  useEffect(() => {
    if (!visible) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose()
      return true
    })
    return () => subscription.remove()
  }, [onClose, visible])

  if (!visible) return null

  return (
    <Animated.View entering={OPEN} exiting={CLOSE} style={[styles.overlay, { backgroundColor: colors.chatBackground }]}>
      <View
        style={[styles.header, { backgroundColor: colors.sidebar, borderBottomColor: colors.divider, paddingTop: insets.top }]}>
        <View style={styles.headerRow}>
          <View style={styles.titleInset} />
          <Text style={[styles.title, { color: colors.text }]} numberOfLines={1} accessibilityRole="header">
            Notifications
          </Text>
          <View style={styles.slot}>
            <HeaderButton icon="close" label="Close notifications" onPress={onClose} />
          </View>
        </View>
        {liveEnabled ? (
          <View style={styles.tabsRow}>
            <HeaderTabs
              value={activeTab}
              counts={{ pings: center.pingCount, live: center.liveCount }}
              onChange={setTab}
            />
          </View>
        ) : null}
      </View>

      <NotificationBody
        center={center}
        tab={activeTab}
        missedOpen={missedOpen}
        missedMaxHeight={window.height * 0.4}
        bottomInset={insets.bottom}
        account={account}
        channels={channels}
        onMissedOpenChange={setMissedOpen}
        onNavigate={onNavigate}
      />
    </Animated.View>
  )
}

function NotificationBody({
  center,
  tab,
  missedOpen,
  missedMaxHeight,
  bottomInset,
  account,
  channels,
  onMissedOpenChange,
  onNavigate,
}: {
  center: ReturnType<typeof useNotificationCenter>
  tab: Tab
  missedOpen: boolean
  missedMaxHeight: number
  bottomInset: number
  account: ReturnType<typeof usePeepochat>['account']
  channels: ReturnType<typeof usePeepochat>['channels']
  onMissedOpenChange: (open: boolean) => void
  onNavigate: (login: string) => void
}) {
  const colors = useTheme()
  const now = useNow(30_000)
  const { pingNotifications, liveNotifications, missedPingNotifications } = center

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
    if (missedOpen) for (const entry of missedPingNotifications) logins.add(entry.userName)
    return [...logins].sort()
  }, [missedOpen, missedPingNotifications, pingNotifications])
  // Re-renders the rows when pictures arrive.
  const avatarsVersion = useUserAvatars(senders, account)

  const bulkTab: NotificationTab = tab
  const unreadCount = tab === 'live' ? center.liveCount : center.pingCount
  const historyCount = tab === 'live' ? liveNotifications.length : pingNotifications.length

  const pingList = (
    <FlatList
      data={pingNotifications}
      keyExtractor={(item) => item.id}
      extraData={`${now}:${avatarsVersion}:${channelMeta.size}`}
      renderItem={({ item }) => (
        <PingRow
          notification={item}
          tab="pings"
          channelLabel={label(item.channelLogin)}
          avatarUri={getUserAvatar(item.userName)}
          now={now}
          onNavigate={onNavigate}
        />
      )}
      ListEmptyComponent={<EmptyState message="No ping notifications yet." />}
      contentContainerStyle={pingNotifications.length === 0 ? styles.emptyContainer : undefined}
      style={styles.list}
    />
  )

  const liveList = (
    <FlatList
      data={liveNotifications}
      keyExtractor={(item) => item.id}
      extraData={`${now}:${channelMeta.size}`}
      renderItem={({ item }) => (
        <LiveRow
          notification={item}
          channelLabel={label(item.channelLogin)}
          profileImageUrl={channelMeta.get(item.channelLogin)?.profileImageUrl}
          now={now}
          onNavigate={onNavigate}
        />
      )}
      ListEmptyComponent={<EmptyState message="No live notifications yet." />}
      contentContainerStyle={[
        liveNotifications.length === 0 ? styles.emptyContainer : undefined,
        { paddingBottom: bottomInset },
      ]}
      style={styles.list}
    />
  )

  return (
    <View style={styles.body}>
      {historyCount > 0 ? (
        <View style={styles.bulk}>
          <SmallButton icon="delete" label="Clear history" onPress={() => notificationCenter.dismissAll(bulkTab)} />
          <SmallButton
            icon="markRead"
            label="Mark all as read"
            disabled={unreadCount === 0}
            onPress={() => notificationCenter.markAllRead(bulkTab)}
          />
        </View>
      ) : null}

      {tab === 'live' ? (
        liveList
      ) : (
        <View style={styles.body}>
          {pingList}
          {missedPingNotifications.length > 0 ? (
            <View style={{ paddingBottom: bottomInset }}>
              {missedOpen ? (
                <FlatList
                  data={missedPingNotifications}
                  keyExtractor={(item) => item.id}
                  extraData={`${now}:${avatarsVersion}:${channelMeta.size}`}
                  renderItem={({ item }) => (
                    <PingRow
                      notification={item}
                      tab="missed"
                      channelLabel={label(item.channelLogin)}
                      avatarUri={getUserAvatar(item.userName)}
                      now={now}
                      onNavigate={onNavigate}
                    />
                  )}
                  style={[styles.missedList, { maxHeight: missedMaxHeight, borderTopColor: colors.divider }]}
                />
              ) : null}
              <View style={[styles.missedHeader, { borderTopColor: colors.divider, backgroundColor: colors.sidebar }]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: missedOpen }}
                  accessibilityLabel={`Missed pings${countLabel(center.missedCount)}`}
                  onPress={() => onMissedOpenChange(!missedOpen)}
                  style={styles.missedToggle}>
                  <Icon name="history" size={18} color={colors.textSecondary} />
                  <Text style={[styles.missedTitle, { color: colors.text }]} numberOfLines={1}>
                    Missed pings
                    <Text style={{ color: colors.textSecondary }}>{countLabel(center.missedCount)}</Text>
                  </Text>
                </Pressable>
                {missedOpen ? (
                  <>
                    {center.missedCount > 0 ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Mark all missed pings as read"
                        hitSlop={4}
                        onPress={() => notificationCenter.markAllRead('missed')}
                        style={({ pressed }) => [styles.rowAction, pressed && { backgroundColor: colors.backgroundSelected }]}>
                        <Icon name="markRead" size={18} color={colors.textSecondary} />
                      </Pressable>
                    ) : null}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Clear missed pings"
                      hitSlop={4}
                      onPress={() => {
                        notificationCenter.dismissAll('missed')
                        onMissedOpenChange(false)
                      }}
                      style={({ pressed }) => [styles.rowAction, pressed && { backgroundColor: colors.backgroundSelected }]}>
                      <Icon name="delete" size={18} color={colors.textSecondary} />
                    </Pressable>
                  </>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={missedOpen ? 'Collapse missed pings' : 'Expand missed pings'}
                  onPress={() => onMissedOpenChange(!missedOpen)}
                  style={styles.missedChevron}>
                  <View style={missedOpen ? styles.flipped : undefined}>
                    <Icon name="chevronUp" size={20} color={colors.textSecondary} />
                  </View>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={{ height: bottomInset }} />
          )}
        </View>
      )}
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
  headerButton: {
    width: TOP_BAR_BUTTON_SIZE,
    height: TOP_BAR_BUTTON_SIZE,
    borderRadius: TOP_BAR_BUTTON_SIZE / 2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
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
    padding: 3,
    gap: 3,
    borderRadius: Radius.md + 2,
    borderWidth: 1,
  },
  tab: {
    flex: 1,
    height: 32,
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
  bulk: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
  },
  smallButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one + 2,
    paddingHorizontal: Spacing.three - 4,
    height: 34,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  smallButtonText: {
    fontSize: 13,
    fontFamily: Fonts.medium,
  },
  list: {
    flex: 1,
  },
  emptyContainer: {
    flexGrow: 1,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.five,
    gap: Spacing.three - 4,
  },
  emptyIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    fontSize: 14,
    fontFamily: Fonts.regular,
    textAlign: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingLeft: Spacing.three,
    paddingRight: Spacing.two,
    paddingVertical: Spacing.three - 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  read: {
    opacity: 0.6,
  },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    gap: Spacing.three - 4,
  },
  pressed: {
    opacity: 0.6,
  },
  rowText: {
    flex: 1,
    minWidth: 0,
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
  rowActions: {
    flexDirection: 'row',
    marginLeft: Spacing.one,
  },
  rowAction: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  missedList: {
    flexGrow: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  missedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingRight: Spacing.one,
  },
  missedToggle: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingLeft: Spacing.three,
    paddingVertical: Spacing.three - 4,
  },
  missedTitle: {
    flexShrink: 1,
    fontSize: 14,
    fontFamily: Fonts.medium,
  },
  missedChevron: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flipped: {
    transform: [{ rotate: '180deg' }],
  },
  disabled: {
    opacity: 0.4,
  },
})
