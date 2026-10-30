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
  Linking,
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
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import { AddChannelModal } from '@/components/chrome/add-channel-modal'
import { ChannelAvatar } from '@/components/chrome/channel-avatar'
import { ChannelRail } from '@/components/chrome/channel-rail'
import { CHROME_ANIMATION_MS, SIDEBAR_RAIL_WIDTH } from '@/components/chrome/constants'
import { TopBar } from '@/components/chrome/top-bar'
import { Sheet } from '@/components/ui/sheet'
import { SheetMenu, type SheetMenuItem } from '@/components/ui/sheet-menu'
import { Fonts, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useChatMeta, useChatSession } from '@/hooks/chat/use-chat'
import { useTwitchAuth } from '@/hooks/twitch/use-twitch-auth'
import { useTheme } from '@/hooks/use-theme'
import { fetchTwitchUsersByLogin } from '@/lib/twitch/twitch-api'

const TIMING = { duration: CHROME_ANIMATION_MS, easing: Easing.out(Easing.cubic) }

function openOnTwitch(login: string) {
  void Linking.openURL(`https://www.twitch.tv/${login}`).catch(() => {})
}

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
  const { account, channels, activeChannelLogin, removeChannel } = usePeepochat()
  const { signOut } = useTwitchAuth()
  const meta = useChatMeta()
  useChatSession()
  useRefreshChannelProfiles()

  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [overlayMounted, setOverlayMounted] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [optionsLogin, setOptionsLogin] = useState<string | null>(null)
  const progress = useSharedValue(0)
  const gestureStart = useSharedValue(0)
  const blurTarget = useRef<View>(null)

  const activeChannel = useMemo(
    () => channels.find((channel) => channel.login === activeChannelLogin) ?? null,
    [activeChannelLogin, channels]
  )
  const optionsChannel = channels.find((channel) => channel.login === optionsLogin) ?? null

  const settle = useCallback(
    (open: boolean) => {
      setSidebarOpen(open)
      if (open) setOverlayMounted(true)
      progress.set(
        withTiming(open ? 1 : 0, TIMING, (finished) => {
          if (finished && !open) scheduleOnRN(setOverlayMounted, false)
        })
      )
    },
    [progress]
  )

  const toggleSidebar = useCallback(() => settle(!sidebarOpen), [settle, sidebarOpen])
  const closeSidebar = useCallback(() => settle(false), [settle])

  useEffect(() => {
    if (!sidebarOpen) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      settle(false)
      return true
    })
    return () => subscription.remove()
  }, [settle, sidebarOpen])

  // Horizontal drags on the chat open/close the sidebar; vertical drags
  // still scroll chat.
  const swipe = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX([-18, 18])
        .failOffsetY([-14, 14])
        .onStart(() => {
          gestureStart.set(progress.get())
          scheduleOnRN(setOverlayMounted, true)
        })
        .onUpdate((event) => {
          const next = gestureStart.get() + event.translationX / SIDEBAR_RAIL_WIDTH
          progress.set(Math.min(1, Math.max(0, next)))
        })
        .onEnd((event) => {
          const projected = progress.get() + (event.velocityX / SIDEBAR_RAIL_WIDTH) * 0.08
          scheduleOnRN(settle, projected > 0.5)
        }),
    [gestureStart, progress, settle]
  )

  const handleMenuPress = useCallback(() => setMenuOpen(true), [])
  const handleOptions = useCallback((login: string) => setOptionsLogin(login), [])

  const confirmRemove = useCallback(
    (login: string, name: string) => {
      Alert.alert(`Remove ${name}?`, 'You can add the channel again at any time.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => removeChannel(login) },
      ])
    },
    [removeChannel]
  )

  const channelItems = (login: string, name: string, close: () => void): SheetMenuItem[] => [
    {
      key: 'open',
      label: 'Open on Twitch',
      icon: 'open',
      onPress: () => {
        close()
        openOnTwitch(login)
      },
    },
    {
      key: 'remove',
      label: 'Remove channel',
      icon: 'delete',
      destructive: true,
      onPress: () => {
        close()
        confirmRemove(login, name)
      },
    },
  ]

  const menuItems: SheetMenuItem[] = [
    ...(activeChannel
      ? channelItems(activeChannel.login, activeChannel.displayName || activeChannel.login, () =>
          setMenuOpen(false)
        )
      : []),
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
        live={activeChannel ? (meta.live[activeChannel.login] ?? null) : null}
        progress={progress}
        onToggleSidebar={toggleSidebar}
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

      <Sheet visible={optionsChannel !== null} onClose={() => setOptionsLogin(null)}>
        {optionsChannel ? (
          <>
            <View style={styles.account}>
              <ChannelAvatar login={optionsChannel.login} uri={optionsChannel.profileImageUrl} size={40} />
              <View style={styles.accountText}>
                <Text style={[styles.accountName, { color: colors.text }]} numberOfLines={1}>
                  {optionsChannel.displayName || optionsChannel.login}
                </Text>
                <Text style={[styles.accountLogin, { color: colors.textSecondary }]} numberOfLines={1}>
                  {meta.live[optionsChannel.login]?.title ?? 'Offline'}
                </Text>
              </View>
            </View>
            <SheetMenu
              items={channelItems(
                optionsChannel.login,
                optionsChannel.displayName || optionsChannel.login,
                () => setOptionsLogin(null)
              )}
            />
          </>
        ) : null}
      </Sheet>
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
