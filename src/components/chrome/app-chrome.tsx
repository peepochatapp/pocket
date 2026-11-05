import { BlurTargetView, BlurView } from 'expo-blur'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react'
import { BackHandler, Platform, Pressable, StyleSheet, View } from 'react-native'
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler'
import Animated, {
  Easing,
  interpolate,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets'

import { AddChannelModal } from '@/components/chrome/add-channel-modal'
import { ChannelContextMenu, type MenuAnchor } from '@/components/chrome/channel-context-menu'
import { ChannelRail } from '@/components/chrome/channel-rail'
import { ChannelSheet } from '@/components/chrome/channel-sheet'
import { ChromeActionsProvider, type ChromeActions } from '@/components/chrome/chrome-actions'
import { CHROME_ANIMATION_MS, SIDEBAR_RAIL_WIDTH } from '@/components/chrome/constants'
import { TopBar } from '@/components/chrome/top-bar'
import { NotificationCenterScreen } from '@/components/notifications/notification-center-screen'
import { SearchScreen, type SearchRequest } from '@/components/search/search-screen'
import { SettingsScreen } from '@/components/settings/settings-screen'
import { usePeepochat } from '@/context/peepochat-context'
import { useLiveStream } from '@/hooks/chat/use-chat'
import { useKeepScreenOn } from '@/hooks/use-keep-screen-on'
import { useTheme } from '@/hooks/use-theme'
import { chatStore } from '@/lib/chat/chat-store'
import { requestChatMessageJump } from '@/lib/chat/message-jump'
import { useHasUnreadPings, useNotificationUnreadCount } from '@/lib/notifications/notification-center'
import { onOpenChannelRequest } from '@/lib/notifications/open-channel'
import { onUserSearchRequest } from '@/lib/search/user-search'
import type { ChatSearchResult } from '@/lib/search/chat-search'
import { fetchTwitchUsersByLogin } from '@/lib/twitch/twitch-api'
import { showSnackbar } from '@/lib/ui/snackbar'

const TIMING = { duration: CHROME_ANIMATION_MS, easing: Easing.out(Easing.cubic) }

/** Twitch's users endpoint takes at most 100 logins per request. */
const PROFILE_BATCH = 100
const PROFILE_RETRY_MS = 5_000
const PROFILE_RETRY_MAX_MS = 5 * 60_000

/** Refresh stored names/avatars once per session; streamers change them. */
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
    []
  )

  useEffect(() => {
    if (refreshed.current || inFlight.current || retryTimer.current || !account || channels.length === 0) return
    inFlight.current = true
    const logins = channels.map((channel) => channel.login)
    const batches: string[][] = []
    for (let i = 0; i < logins.length; i += PROFILE_BATCH) batches.push(logins.slice(i, i + PROFILE_BATCH))
    void Promise.allSettled(
      batches.map((batch) => fetchTwitchUsersByLogin(batch, account.accessToken, account.clientId))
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
            (stored.displayName !== user.displayName || stored.profileImageUrl !== user.profileImageUrl)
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
      // Back off so a dead network or bad token doesn't hammer Twitch.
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
  const { channels, activeChannelLogin, setActiveChannel, config } = usePeepochat()
  const activeLive = useLiveStream(activeChannelLogin)
  const showLive = config.highlights.liveIndicatorsEnabled && activeLive !== null
  useRefreshChannelProfiles()
  const hasPings = useHasUnreadPings()
  const notificationCount = useNotificationUnreadCount()

  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [overlayMounted, setOverlayMounted] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchRequest, setSearchRequest] = useState<SearchRequest | null>(null)
  // Settings, search and notifications cover chat.
  useKeepScreenOn(activeChannelLogin, !settingsOpen && !searchOpen && !notificationsOpen)
  const [sheetLogin, setSheetLogin] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ login: string; anchor: MenuAnchor } | null>(null)
  const progress = useSharedValue(0)
  /** Where the sidebar is headed. Lives on the UI thread so taps and drags can't disagree. */
  const target = useSharedValue(0)
  const dragging = useSharedValue(false)
  const gestureStart = useSharedValue(0)
  const blurTarget = useRef<View>(null)

  const activeChannel = useMemo(
    () => channels.find((channel) => channel.login === activeChannelLogin) ?? null,
    [activeChannelLogin, channels]
  )
  const sheetChannel = channels.find((channel) => channel.login === sheetLogin) ?? null
  const menuChannel = channels.find((channel) => channel.login === menu?.login) ?? null

  // React only mirrors the UI thread: `sidebarOpen` drives the tap-to-close
  // overlay and back button, `overlayMounted` keeps the blur up while visible.
  useAnimatedReaction(
    () => target.get() === 1,
    (open, previous) => {
      if (open !== previous) scheduleOnRN(setSidebarOpen, open)
    }
  )
  useAnimatedReaction(
    () => target.get() === 1 || dragging.get() || progress.get() > 0,
    (shown, previous) => {
      if (shown !== previous) scheduleOnRN(setOverlayMounted, shown)
    }
  )

  const settle = useCallback(
    (open: boolean) => {
      'worklet'
      target.set(open ? 1 : 0)
      progress.set(withTiming(open ? 1 : 0, TIMING))
    },
    [progress, target]
  )

  const toggleSidebar = useCallback(
    () =>
      scheduleOnUI(() => {
        'worklet'
        settle(target.get() !== 1)
      }),
    [settle, target]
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

  // Horizontal drags on the chat open/close the sidebar; vertical drags
  // still scroll chat.
  const swipe = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX([-18, 18])
        .failOffsetY([-14, 14])
        .onStart(() => {
          dragging.set(true)
          gestureStart.set(progress.get())
        })
        .onUpdate((event) => {
          const next = gestureStart.get() + event.translationX / SIDEBAR_RAIL_WIDTH
          progress.set(Math.min(1, Math.max(0, next)))
        })
        // Finalize also runs when the drag is cancelled (e.g. a sheet opens
        // mid-swipe), so the sidebar never strands half-open.
        .onFinalize((event) => {
          if (!dragging.get()) return
          dragging.set(false)
          const projected = progress.get() + (event.velocityX / SIDEBAR_RAIL_WIDTH) * 0.08
          settle(projected > 0.5)
        }),
    [dragging, gestureStart, progress, settle]
  )

  const openNotifications = useCallback(() => setNotificationsOpen(true), [])
  const closeNotifications = useCallback(() => setNotificationsOpen(false), [])
  const openSettings = useCallback(() => setSettingsOpen(true), [])
  const handleOptions = useCallback(
    (login: string, anchor: MenuAnchor) => setMenu({ login, anchor }),
    []
  )
  const closeMenu = useCallback(() => setMenu(null), [])
  const handleChannelPress = useCallback(() => setSheetLogin(activeChannelLogin), [activeChannelLogin])
  const closeChannelSheet = useCallback(() => setSheetLogin(null), [])

  const closeSettings = useCallback(() => setSettingsOpen(false), [])
  const openAddChannel = useCallback(() => setAddOpen(true), [])
  const chromeActions = useMemo<ChromeActions>(() => ({ openAddChannel }), [openAddChannel])

  // Global from the top bar; scoped to one channel from its menu.
  const openSearch = useCallback((channel: string | null) => {
    setSearchRequest((current) => ({ id: (current?.id ?? 0) + 1, channel }))
    setSearchOpen(true)
  }, [])
  const openGlobalSearch = useCallback(() => openSearch(null), [openSearch])

  // From a user card: covers whatever the card was opened from.
  useEffect(
    () =>
      onUserSearchRequest(({ channel, login }) => {
        setSheetLogin(null)
        setNotificationsOpen(false)
        setSettingsOpen(false)
        setMenu(null)
        closeSidebar()
        setSearchRequest((current) => ({ id: (current?.id ?? 0) + 1, channel, user: login }))
        setSearchOpen(true)
      }),
    [closeSidebar]
  )
  const closeSearch = useCallback(() => setSearchOpen(false), [])

  // From the notification center or a tapped notification: straight to the
  // channel's chat, with everything on top of it closed.
  const openChannel = useCallback(
    (login: string) => {
      if (!channels.some((channel) => channel.login === login)) return
      setActiveChannel(login)
      setNotificationsOpen(false)
      setSettingsOpen(false)
      setSearchOpen(false)
      setSheetLogin(null)
      setMenu(null)
      closeSidebar()
    },
    [channels, closeSidebar, setActiveChannel]
  )
  useEffect(() => onOpenChannelRequest(openChannel), [openChannel])

  // A ping from the notification center: its channel, scrolled to the message
  // if chat still has it.
  const openPing = useCallback(
    (login: string, messageId: string) => {
      if (!channels.some((channel) => channel.login === login)) return
      const found = chatStore.getRows(login).some((row) => row.id === messageId)
      openChannel(login)
      if (found) requestChatMessageJump(login, messageId)
      else showSnackbar({ message: 'This message is no longer available.' })
    },
    [channels, openChannel]
  )

  const jumpToResult = useCallback(
    (result: ChatSearchResult) => {
      openChannel(result.channel)
      requestChatMessageJump(result.channel, result.row.id)
    },
    [openChannel]
  )

  const railStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: interpolate(progress.get(), [0, 1], [-SIDEBAR_RAIL_WIDTH * 0.35, 0]) }],
    opacity: interpolate(progress.get(), [0, 0.6], [0, 1], 'clamp'),
  }))

  const shellStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: interpolate(progress.get(), [0, 1], [0, SIDEBAR_RAIL_WIDTH]) }],
  }))

  const overlayStyle = useAnimatedStyle(() => ({ opacity: progress.get() }))

  return (
    <GestureHandlerRootView style={[styles.root, { backgroundColor: colors.sidebar }]}>
      <TopBar
        channel={activeChannel}
        live={showLive}
        progress={progress}
        sidebarOpen={sidebarOpen}
        hasPings={hasPings}
        notificationCount={notificationCount}
        onToggleSidebar={toggleSidebar}
        onChannelPress={handleChannelPress}
        onNotificationsPress={openNotifications}
        onSearchPress={openGlobalSearch}
        onSettingsPress={openSettings}
      />

      <View style={styles.body}>
        <Animated.View style={[styles.rail, railStyle]}>
          <ChannelRail
            onSelectChannel={closeSidebar}
            onAddChannel={openAddChannel}
            onChannelOptions={handleOptions}
          />
        </Animated.View>

        <GestureDetector gesture={swipe}>
          <Animated.View
            style={[
              styles.shell,
              { backgroundColor: colors.chatBackground, borderColor: colors.divider },
              shellStyle,
            ]}>
            <BlurTargetView ref={blurTarget} style={styles.content}>
              <ChromeActionsProvider value={chromeActions}>{children}</ChromeActionsProvider>
            </BlurTargetView>

            {overlayMounted ? (
              <Animated.View
                style={[StyleSheet.absoluteFill, overlayStyle]}
                pointerEvents={sidebarOpen ? 'auto' : 'none'}>
                {Platform.OS === 'web' ? null : (
                  <BlurView
                    blurTarget={blurTarget}
                    blurMethod="dimezisBlurViewSdk31Plus"
                    intensity={24}
                    tint="dark"
                    style={StyleSheet.absoluteFill}
                  />
                )}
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

      <AddChannelModal visible={addOpen} onClose={() => setAddOpen(false)} onAdded={closeSidebar} />

      <ChannelSheet channel={sheetChannel} onClose={closeChannelSheet} onSearch={openSearch} />

      <ChannelContextMenu channel={menuChannel} anchor={menu?.anchor ?? null} onClose={closeMenu} />

      <NotificationCenterScreen visible={notificationsOpen} onClose={closeNotifications} onNavigate={openChannel}
        onOpenPing={openPing}
      />

      <SearchScreen visible={searchOpen} request={searchRequest} onClose={closeSearch} onJump={jumpToResult} />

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
  // The chat panel carries the divider (top + left edge), so the rail reads
  // as part of the top bar when the sidebar opens.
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
