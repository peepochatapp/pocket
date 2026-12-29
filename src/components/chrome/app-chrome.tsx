import { BlurTargetView, BlurView } from 'expo-blur'
import { useCallback, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react'
import { BackHandler, Platform, Pressable, StyleSheet, View, type ViewInstance } from 'react-native'
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler'
import Animated, {
  Easing,
  interpolate,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets'

import { AddChannelModal } from '@/components/chrome/add-channel-modal'
import {
  ChannelContextMenu,
  SplitContextMenu,
  type MenuAnchor,
} from '@/components/chrome/channel-context-menu'
import { ChannelRail } from '@/components/chrome/channel-rail'
import { ChannelSheet } from '@/components/chrome/channel-sheet'
import { ChromeActionsProvider, type ChromeActions } from '@/components/chrome/chrome-actions'
import { CHROME_ANIMATION_MS, SIDEBAR_RAIL_WIDTH } from '@/components/chrome/constants'
import {
  createSwipeReplyTarget,
  MessageSwipeProvider,
  SWIPE_REPLY_DISTANCE,
  SWIPE_REPLY_MAX,
  type MessageSwipe,
} from '@/components/chrome/message-swipe'
import { TopBar } from '@/components/chrome/top-bar'
import { NotificationCenterScreen } from '@/components/notifications/notification-center-screen'
import { SearchScreen, type SearchRequest } from '@/components/search/search-screen'
import { SettingsScreen } from '@/components/settings/settings-screen'
import { Motion } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { usePerformance } from '@/context/performance-context'
import { useSidePanelWidth } from '@/hooks/use-adaptive-layout'
import { useKeepScreenOn } from '@/hooks/use-keep-screen-on'
import { useSplitView } from '@/hooks/use-split-view'
import { useTheme } from '@/hooks/use-theme'
import { chatStore } from '@/lib/chat/chat-store'
import { requestChatMessageJump } from '@/lib/chat/message-jump'
import {
  useHasUnreadPings,
  useNotificationUnreadCount,
} from '@/lib/notifications/notification-center'
import { onOpenChannelRequest } from '@/lib/notifications/open-channel'
import { onUserSearchRequest } from '@/lib/search/user-search'
import type { ChatSearchResult } from '@/lib/search/chat-search'
import { fetchTwitchUsersByLogin } from '@/lib/twitch/twitch-api'
import { thresholdHaptic } from '@/lib/ui/haptics'
import { showSnackbar } from '@/lib/ui/snackbar'

const TIMING = { duration: CHROME_ANIMATION_MS, easing: Easing.out(Easing.cubic) }
const REPLY_RESISTANCE = 0.35
const NOTIFICATIONS_OPEN_AT = 0.4

const SWIPE_IDLE = 0
const SWIPE_SIDEBAR = 1
const SWIPE_NOTIFICATIONS = 2
const SWIPE_REPLY = 3
const SWIPE_NONE = 4
const SWIPE_PENDING = 5

const PROFILE_BATCH = 100
const PROFILE_RETRY_MS = 5_000
const PROFILE_RETRY_MAX_MS = 5 * 60_000

function useRefreshChannelProfiles() {
  const { account, channels, updateChannel } = usePeepochat()
  const refreshed = useRef(false)
  const inFlight = useRef(false)
  const failures = useRef(0)
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(
    () => () => {
      if (retryTimer.current) clearTimeout(retryTimer.current)
    },
    [],
  )

  useEffect(() => {
    if (
      refreshed.current ||
      inFlight.current ||
      retryTimer.current ||
      !account ||
      channels.length === 0
    )
      return
    inFlight.current = true
    const logins = channels.map((channel) => channel.login)
    const batches: string[][] = []
    for (let i = 0; i < logins.length; i += PROFILE_BATCH)
      batches.push(logins.slice(i, i + PROFILE_BATCH))
    void Promise.allSettled(
      batches.map((batch) => fetchTwitchUsersByLogin(batch, account.accessToken, account.clientId)),
    ).then((results) => {
      inFlight.current = false
      let failed = false
      for (const result of results) {
        if (result.status === 'rejected') {
          failed = true
          continue
        }
        for (const user of result.value) {
          const stored = channels.find((channel) => channel.login === user.login)
          if (
            stored &&
            (stored.displayName !== user.displayName ||
              stored.profileImageUrl !== user.profileImageUrl)
          ) {
            updateChannel(user.login, {
              displayName: user.displayName,
              profileImageUrl: user.profileImageUrl,
            })
          }
        }
      }
      if (!failed) {
        refreshed.current = true
        return
      }
      const delay = Math.min(PROFILE_RETRY_MS * 2 ** failures.current, PROFILE_RETRY_MAX_MS)
      failures.current += 1
      retryTimer.current = setTimeout(() => {
        retryTimer.current = null
        setAttempt((count) => count + 1)
      }, delay)
    })
  }, [account, attempt, channels, updateChannel])
}

export function AppChrome({ children }: PropsWithChildren) {
  const colors = useTheme()
  const { channels, splits, setActiveChannel, config } = usePeepochat()
  const { canSplit, visibleLogins } = useSplitView()
  const { reduceMotion, system } = usePerformance()
  const blurSidebar = Platform.OS !== 'web' && !reduceMotion && !system.slowDevice
  useRefreshChannelProfiles()
  const hasPings = useHasUnreadPings()
  const notificationCount = useNotificationUnreadCount()

  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [overlayMounted, setOverlayMounted] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [notificationsDragging, setNotificationsDragging] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchRequest, setSearchRequest] = useState<SearchRequest | null>(null)
  useKeepScreenOn(visibleLogins, !settingsOpen && !searchOpen && !notificationsOpen)
  const [sheetLogin, setSheetLogin] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ login: string; anchor: MenuAnchor } | null>(null)
  const [splitMenu, setSplitMenu] = useState<{ id: string; anchor: MenuAnchor } | null>(null)
  const progress = useSharedValue(0)
  const target = useSharedValue(0)
  const dragging = useSharedValue(false)
  const gestureStart = useSharedValue(0)
  const swipeKind = useSharedValue(SWIPE_IDLE)
  const notificationsDrag = useSharedValue(1)
  const replyOffset = useSharedValue(0)
  const replyTracking = useSharedValue(false)
  const replyArmed = useSharedValue(false)
  const replyEligible = useSharedValue(false)
  const replyStart = useSharedValue(0)
  const replyRebase = useSharedValue(false)
  const [replyTarget] = useState(createSwipeReplyTarget)
  const blurTarget = useRef<ViewInstance>(null)
  const panelWidth = useSidePanelWidth()
  const swipeLeftAction = config.chat.swipeLeftAction

  const visibleChannels = useMemo(
    () => channels.filter((channel) => visibleLogins.includes(channel.login)),
    [channels, visibleLogins],
  )
  const sheetChannel = channels.find((channel) => channel.login === sheetLogin) ?? null
  const menuChannel = channels.find((channel) => channel.login === menu?.login) ?? null
  if (splitMenu && !canSplit) setSplitMenu(null)
  const menuSplit = splits.find((split) => split.id === splitMenu?.id) ?? null

  useAnimatedReaction(
    () => target.get() === 1,
    (open, previous) => {
      if (open !== previous) scheduleOnRN(setSidebarOpen, open)
    },
  )
  useAnimatedReaction(
    () => target.get() === 1 || dragging.get() || progress.get() > 0,
    (shown, previous) => {
      if (shown !== previous) scheduleOnRN(setOverlayMounted, shown)
    },
  )

  const settle = useCallback(
    (open: boolean) => {
      'worklet'
      target.set(open ? 1 : 0)
      progress.set(withTiming(open ? 1 : 0, TIMING))
    },
    [progress, target],
  )

  const toggleSidebar = useCallback(
    () =>
      scheduleOnUI(() => {
        'worklet'
        settle(target.get() !== 1)
      }),
    [settle, target],
  )
  const closeSidebar = useCallback(() => scheduleOnUI(settle, false), [settle])

  useEffect(() => {
    if (!sidebarOpen) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      closeSidebar()
      return true
    })
    return () => subscription.remove()
  }, [closeSidebar, sidebarOpen])

  const showNotifications = useCallback(() => {
    notificationsDrag.set(1)
    setNotificationsDragging(false)
    setNotificationsOpen(true)
  }, [notificationsDrag])
  const hideNotifications = useCallback(() => {
    setNotificationsDragging(false)
    setNotificationsOpen(false)
  }, [])
  const commitNotificationsDrag = useCallback(() => {
    setNotificationsDragging(false)
    setNotificationsOpen(true)
  }, [])

  const beginReply = useCallback(() => {
    if (swipeKind.get() !== SWIPE_REPLY) return
    if (!replyTarget.begin() || replyTracking.get()) return
    replyRebase.set(true)
    replyTracking.set(true)
  }, [replyRebase, replyTarget, replyTracking, swipeKind])
  const endReply = replyTarget.end
  const messageSwipe = useMemo<MessageSwipe>(
    () => ({
      offset: replyOffset,
      eligible: replyEligible,
      claim: replyTarget.claim,
      release: replyTarget.release,
    }),
    [replyEligible, replyOffset, replyTarget],
  )

  const swipe = useMemo(() => {
    const leftKind =
      swipeLeftAction === 'notifications'
        ? SWIPE_NOTIFICATIONS
        : swipeLeftAction === 'reply'
          ? SWIPE_REPLY
          : SWIPE_NONE
    return Gesture.Pan()
      .activeOffsetX([-18, 18])
      .failOffsetY([-14, 14])
      .onBegin(() => {
        replyEligible.set(false)
      })
      .onStart(() => {
        gestureStart.set(progress.get())
        if (progress.get() === 0) {
          swipeKind.set(SWIPE_PENDING)
          return
        }
        swipeKind.set(SWIPE_SIDEBAR)
        dragging.set(true)
      })
      .onUpdate((event) => {
        if (swipeKind.get() === SWIPE_PENDING) {
          if (event.translationX === 0) return
          if (event.translationX > 0) {
            swipeKind.set(SWIPE_SIDEBAR)
            dragging.set(true)
          } else {
            swipeKind.set(leftKind)
            if (leftKind === SWIPE_NOTIFICATIONS) {
              notificationsDrag.set(0)
              scheduleOnRN(setNotificationsDragging, true)
            } else if (leftKind === SWIPE_REPLY) {
              const tracking = replyEligible.get()
              replyTracking.set(tracking)
              replyRebase.set(false)
              replyArmed.set(false)
              replyStart.set(event.translationX)
              replyOffset.set(0)
              scheduleOnRN(beginReply)
            }
          }
        }
        const kind = swipeKind.get()
        if (kind === SWIPE_SIDEBAR) {
          const next = gestureStart.get() + event.translationX / SIDEBAR_RAIL_WIDTH
          progress.set(Math.min(1, Math.max(0, next)))
        } else if (kind === SWIPE_NOTIFICATIONS) {
          notificationsDrag.set(Math.min(1, Math.max(0, -event.translationX / panelWidth)))
        } else if (kind === SWIPE_REPLY) {
          if (replyRebase.get()) {
            replyRebase.set(false)
            replyStart.set(event.translationX)
          }
          const pull = Math.max(0, replyStart.get() - event.translationX)
          const eased =
            pull <= SWIPE_REPLY_DISTANCE
              ? pull
              : SWIPE_REPLY_DISTANCE + (pull - SWIPE_REPLY_DISTANCE) * REPLY_RESISTANCE
          replyOffset.set(replyTracking.get() ? -Math.min(SWIPE_REPLY_MAX, eased) : 0)
          const armed = pull >= SWIPE_REPLY_DISTANCE
          if (armed !== replyArmed.get()) {
            replyArmed.set(armed)
            if (armed && replyTracking.get()) scheduleOnRN(thresholdHaptic)
          }
        }
      })
      .onFinalize((event) => {
        const kind = swipeKind.get()
        swipeKind.set(SWIPE_IDLE)
        if (kind === SWIPE_SIDEBAR) {
          dragging.set(false)
          const projected = progress.get() + (event.velocityX / SIDEBAR_RAIL_WIDTH) * 0.08
          settle(projected > 0.5)
        } else if (kind === SWIPE_NOTIFICATIONS) {
          const projected = notificationsDrag.get() - (event.velocityX / panelWidth) * 0.15
          if (projected > NOTIFICATIONS_OPEN_AT) {
            notificationsDrag.set(withTiming(1, TIMING))
            scheduleOnRN(commitNotificationsDrag)
          } else {
            notificationsDrag.set(
              withTiming(0, TIMING, (finished) => {
                if (finished) scheduleOnRN(setNotificationsDragging, false)
              }),
            )
          }
        } else if (kind === SWIPE_REPLY) {
          const commit = replyTracking.get() && replyArmed.get()
          replyTracking.set(false)
          replyArmed.set(false)
          replyOffset.set(withSpring(0, Motion.spatial))
          scheduleOnRN(endReply, commit)
        }
      })
  }, [
    beginReply,
    commitNotificationsDrag,
    dragging,
    endReply,
    gestureStart,
    notificationsDrag,
    progress,
    replyArmed,
    replyEligible,
    replyOffset,
    replyRebase,
    replyStart,
    replyTracking,
    settle,
    swipeKind,
    swipeLeftAction,
    panelWidth,
  ])

  const openSettings = useCallback(() => setSettingsOpen(true), [])
  const handleOptions = useCallback(
    (login: string, anchor: MenuAnchor) => setMenu({ login, anchor }),
    [],
  )
  const handleSplitOptions = useCallback(
    (id: string, anchor: MenuAnchor) => setSplitMenu({ id, anchor }),
    [],
  )
  const closeMenu = useCallback(() => {
    setMenu(null)
    setSplitMenu(null)
  }, [])
  const closeChannelSheet = useCallback(() => setSheetLogin(null), [])

  const closeSettings = useCallback(() => setSettingsOpen(false), [])
  const openAddChannel = useCallback(() => setAddOpen(true), [])
  const chromeActions = useMemo<ChromeActions>(() => ({ openAddChannel }), [openAddChannel])

  const openSearch = useCallback((channel: string | null) => {
    setSearchRequest((current) => ({ id: (current?.id ?? 0) + 1, channel }))
    setSearchOpen(true)
  }, [])
  const openGlobalSearch = useCallback(() => openSearch(null), [openSearch])

  useEffect(
    () =>
      onUserSearchRequest(({ channel, login }) => {
        setSheetLogin(null)
        hideNotifications()
        setSettingsOpen(false)
        closeMenu()
        closeSidebar()
        setSearchRequest((current) => ({ id: (current?.id ?? 0) + 1, channel, user: login }))
        setSearchOpen(true)
      }),
    [closeMenu, closeSidebar, hideNotifications],
  )
  const closeSearch = useCallback(() => setSearchOpen(false), [])

  const openChannel = useCallback(
    (login: string) => {
      if (!channels.some((channel) => channel.login === login)) return
      setActiveChannel(login)
      hideNotifications()
      setSettingsOpen(false)
      setSearchOpen(false)
      setSheetLogin(null)
      closeMenu()
      closeSidebar()
    },
    [channels, closeMenu, closeSidebar, hideNotifications, setActiveChannel],
  )
  useEffect(() => onOpenChannelRequest(openChannel), [openChannel])

  const openPing = useCallback(
    (login: string, messageId: string) => {
      if (!channels.some((channel) => channel.login === login)) return
      const found = chatStore.getRows(login).some((row) => row.id === messageId)
      openChannel(login)
      if (found) requestChatMessageJump(login, messageId)
      else showSnackbar({ message: 'This message is no longer available.' })
    },
    [channels, openChannel],
  )

  const jumpToResult = useCallback(
    (result: ChatSearchResult) => {
      openChannel(result.channel)
      requestChatMessageJump(result.channel, result.row.id)
    },
    [openChannel],
  )

  const railStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(progress.get(), [0, 1], [-SIDEBAR_RAIL_WIDTH * 0.35, 0]) },
    ],
    opacity: interpolate(progress.get(), [0, 0.6], [0, 1], 'clamp'),
  }))

  const shellStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: interpolate(progress.get(), [0, 1], [0, SIDEBAR_RAIL_WIDTH]) }],
  }))

  const overlayStyle = useAnimatedStyle(() => ({ opacity: progress.get() }))

  return (
    <GestureHandlerRootView style={[styles.root, { backgroundColor: colors.sidebar }]}>
      <View
        style={styles.root}
        importantForAccessibility={searchOpen ? 'no-hide-descendants' : 'auto'}
      >
        <TopBar
          channels={visibleChannels}
          liveIndicators={config.highlights.liveIndicatorsEnabled}
          progress={progress}
          sidebarOpen={sidebarOpen}
          hasPings={hasPings}
          notificationCount={notificationCount}
          onToggleSidebar={toggleSidebar}
          onChannelPress={setSheetLogin}
          onNotificationsPress={showNotifications}
          onSearchPress={openGlobalSearch}
          onSettingsPress={openSettings}
        />

        <View style={styles.body}>
          <Animated.View style={[styles.rail, railStyle]}>
            <ChannelRail
              onSelectChannel={closeSidebar}
              onAddChannel={openAddChannel}
              onChannelOptions={handleOptions}
              onSplitOptions={handleSplitOptions}
            />
          </Animated.View>

          <GestureDetector gesture={swipe}>
            <Animated.View
              style={[
                styles.shell,
                { backgroundColor: colors.chatBackground, borderColor: colors.divider },
                shellStyle,
              ]}
            >
              <BlurTargetView ref={blurTarget} style={styles.content}>
                <ChromeActionsProvider value={chromeActions}>
                  <MessageSwipeProvider value={messageSwipe}>{children}</MessageSwipeProvider>
                </ChromeActionsProvider>
              </BlurTargetView>

              {overlayMounted ? (
                <Animated.View
                  style={[StyleSheet.absoluteFill, overlayStyle]}
                  pointerEvents={sidebarOpen ? 'auto' : 'none'}
                >
                  {blurSidebar ? (
                    <BlurView
                      blurTarget={blurTarget}
                      blurMethod="dimezisBlurViewSdk31Plus"
                      intensity={24}
                      tint="dark"
                      style={StyleSheet.absoluteFill}
                    />
                  ) : null}
                  <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }]} />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Close channel sidebar"
                    onPress={closeSidebar}
                    style={StyleSheet.absoluteFill}
                  />
                </Animated.View>
              ) : null}
            </Animated.View>
          </GestureDetector>
        </View>
      </View>

      <AddChannelModal visible={addOpen} onClose={() => setAddOpen(false)} onAdded={closeSidebar} />

      <ChannelSheet channel={sheetChannel} onClose={closeChannelSheet} onSearch={openSearch} />

      <ChannelContextMenu
        channel={menuChannel}
        anchor={menu?.anchor ?? null}
        onClose={closeMenu}
        onSplit={closeSidebar}
      />

      <SplitContextMenu split={menuSplit} anchor={splitMenu?.anchor ?? null} onClose={closeMenu} />

      <NotificationCenterScreen
        visible={notificationsOpen || notificationsDragging}
        drag={notificationsDrag}
        animateIn={!notificationsDragging}
        onClose={hideNotifications}
        onNavigate={openChannel}
        onOpenPing={openPing}
      />

      <SearchScreen
        visible={searchOpen}
        request={searchRequest}
        onClose={closeSearch}
        onJump={jumpToResult}
      />

      <SettingsScreen visible={settingsOpen} onClose={closeSettings} />
    </GestureHandlerRootView>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  body: {
    flex: 1,
    overflow: 'hidden',
  },
  rail: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: SIDEBAR_RAIL_WIDTH,
  },
  shell: {
    flex: 1,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    marginLeft: -1,
  },
  content: {
    flex: 1,
  },
})
