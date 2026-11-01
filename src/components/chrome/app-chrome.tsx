import { BlurTargetView, BlurView } from 'expo-blur'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react'
import {
  Alert,
  BackHandler,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native'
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
import { ChannelAvatar } from '@/components/chrome/channel-avatar'
import { ChannelContextMenu, type MenuAnchor } from '@/components/chrome/channel-context-menu'
import { ChannelRail } from '@/components/chrome/channel-rail'
import { ChannelSheet } from '@/components/chrome/channel-sheet'
import { CHROME_ANIMATION_MS, SIDEBAR_RAIL_WIDTH } from '@/components/chrome/constants'
import { TopBar } from '@/components/chrome/top-bar'
import { SettingsScreen } from '@/components/settings/settings-screen'
import { Sheet } from '@/components/ui/sheet'
import { SheetMenu, type SheetMenuItem } from '@/components/ui/sheet-menu'
import { Fonts, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useChatSession } from '@/hooks/chat/use-chat'
import { useTwitchAuth } from '@/hooks/twitch/use-twitch-auth'
import { useTheme } from '@/hooks/use-theme'
import { fetchTwitchUsersByLogin } from '@/lib/twitch/twitch-api'

const TIMING = { duration: CHROME_ANIMATION_MS, easing: Easing.out(Easing.cubic) }

/** Refresh stored names/avatars once per session; streamers change them. */
function useRefreshChannelProfiles() {
  const { account, channels, updateChannel } = usePeepochat()
  const refreshed = useRef(false)

  useEffect(() => {
    if (refreshed.current || !account || channels.length === 0) return
    refreshed.current = true
    const logins = channels.map((channel) => channel.login)
    void fetchTwitchUsersByLogin(logins.slice(0, 100), account.accessToken, account.clientId)
      .then((users) => {
        for (const user of users) {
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
      })
      .catch(() => {})
  }, [account, channels, updateChannel])
}

export function AppChrome({ children }: PropsWithChildren) {
  const colors = useTheme()
  const { account, channels, activeChannelLogin } = usePeepochat()
  const { signOut } = useTwitchAuth()
  useChatSession()
  useRefreshChannelProfiles()

  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [overlayMounted, setOverlayMounted] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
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

  const handleMenuPress = useCallback(() => setMenuOpen(true), [])
  const handleOptions = useCallback(
    (login: string, anchor: MenuAnchor) => setMenu({ login, anchor }),
    []
  )
  const closeMenu = useCallback(() => setMenu(null), [])
  const handleChannelPress = useCallback(() => setSheetLogin(activeChannelLogin), [activeChannelLogin])
  const closeChannelSheet = useCallback(() => setSheetLogin(null), [])

  const closeSettings = useCallback(() => setSettingsOpen(false), [])

  const menuItems: SheetMenuItem[] = [
    {
      key: 'settings',
      label: 'Settings',
      icon: 'settings',
      onPress: () => {
        setMenuOpen(false)
        setSettingsOpen(true)
      },
    },
    {
      key: 'sign-out',
      label: 'Sign out',
      icon: 'logout',
      destructive: true,
      onPress: () => {
        setMenuOpen(false)
        Alert.alert('Sign out?', 'Your channels stay saved on this device.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
        ])
      },
    },
  ]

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
        progress={progress}
        onToggleSidebar={toggleSidebar}
        onChannelPress={handleChannelPress}
        onMenuPress={handleMenuPress}
      />

      <View style={styles.body}>
        <Animated.View style={[styles.rail, railStyle]}>
          <ChannelRail
            onSelectChannel={closeSidebar}
            onAddChannel={() => setAddOpen(true)}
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
              {children}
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

      <Sheet visible={menuOpen} onClose={() => setMenuOpen(false)}>
        {account ? (
          <View style={styles.account}>
            <ChannelAvatar login={account.login} uri={account.profileImageUrl} size={40} />
            <View style={styles.accountText}>
              <Text style={[styles.accountName, { color: colors.text }]} numberOfLines={1}>
                {account.displayName}
              </Text>
              <Text style={[styles.accountLogin, { color: colors.textSecondary }]} numberOfLines={1}>
                Signed in as @{account.login}
              </Text>
            </View>
          </View>
        ) : null}
        <SheetMenu items={menuItems} />
      </Sheet>

      <ChannelSheet channel={sheetChannel} onClose={closeChannelSheet} />

      <ChannelContextMenu channel={menuChannel} anchor={menu?.anchor ?? null} onClose={closeMenu} />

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
  account: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three - 4,
    paddingHorizontal: Spacing.four - 4,
    paddingBottom: Spacing.three - 4,
  },
  accountText: {
    flex: 1,
  },
  accountName: {
    fontSize: 16,
    fontFamily: Fonts.semiBold,
  },
  accountLogin: {
    fontSize: 13,
    fontFamily: Fonts.regular,
  },
})
