import { BlurView } from 'expo-blur'
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react'
import { Alert, Platform, Pressable, StyleSheet, View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'

import { AddChannelModal } from '@/components/chrome/add-channel-modal'
import { ChannelRail } from '@/components/chrome/channel-rail'
import {
  CHROME_ANIMATION_MS,
  SIDEBAR_RAIL_WIDTH,
} from '@/components/chrome/constants'
import { TopBar } from '@/components/chrome/top-bar'
import { usePeepochat } from '@/context/peepochat-context'
import { useTwitchAuth } from '@/hooks/twitch/use-twitch-auth'
import { useTheme } from '@/hooks/use-theme'

type Props = PropsWithChildren

export function AppChrome({ children }: Props) {
  const colors = useTheme()
  const { account, channels, activeChannelLogin } = usePeepochat()
  const { signOut } = useTwitchAuth()

  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const progress = useSharedValue(0)

  const activeChannel = useMemo(
    () =>
      channels.find((channel) => channel.login === activeChannelLogin) ?? null,
    [activeChannelLogin, channels]
  )

  useEffect(() => {
    progress.value = withTiming(sidebarOpen ? 1 : 0, {
      duration: CHROME_ANIMATION_MS,
      easing: Easing.out(Easing.cubic),
    })
  }, [progress, sidebarOpen])

  const toggleSidebar = useCallback(() => {
    setSidebarOpen((value) => !value)
  }, [])

  const closeSidebar = useCallback(() => {
    setSidebarOpen(false)
  }, [])

  const handleEllipsisPress = useCallback(() => {
    const title = account?.displayName || 'Account'
    const message = account?.login
      ? `@${account.login}\nAccount settings will live here later.`
      : 'Account settings will live here later.'

    Alert.alert(title, message, [
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () => {
          void signOut()
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ])
  }, [account, signOut])

  const railStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateX: interpolate(
          progress.value,
          [0, 1],
          [-SIDEBAR_RAIL_WIDTH, 0]
        ),
      },
    ],
  }))

  const chatShellStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateX: interpolate(progress.value, [0, 1], [0, SIDEBAR_RAIL_WIDTH]),
      },
    ],
    borderLeftWidth: interpolate(progress.value, [0, 1], [0, 1]),
  }))

  const overlayStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 1], [0, 1]),
  }))

  return (
    <GestureHandlerRootView
      style={[styles.root, { backgroundColor: colors.sidebar }]}>
      <TopBar
        channel={activeChannel}
        progress={progress}
        onToggleSidebar={toggleSidebar}
        onEllipsisPress={handleEllipsisPress}
      />

      <View style={styles.body}>
        <Animated.View style={[styles.rail, railStyle]}>
          <ChannelRail
            onSelectChannel={closeSidebar}
            onAddChannel={() => setAddOpen(true)}
          />
        </Animated.View>

        <Animated.View
          style={[
            styles.chatShell,
            {
              backgroundColor: colors.chatBackground,
              borderColor: colors.border,
            },
            chatShellStyle,
          ]}>
          <View style={styles.chatContent}>{children}</View>

          <Animated.View
            pointerEvents={sidebarOpen ? 'auto' : 'none'}
            style={[styles.overlay, overlayStyle]}>
            {Platform.OS === 'web' ? (
              <View
                style={[
                  StyleSheet.absoluteFill,
                  { backgroundColor: 'rgba(0,0,0,0.45)' },
                ]}
              />
            ) : (
              <BlurView
                intensity={18}
                tint="dark"
                style={StyleSheet.absoluteFill}
              />
            )}
            <View
              style={[
                StyleSheet.absoluteFill,
                { backgroundColor: 'rgba(0,0,0,0.35)' },
              ]}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Dismiss channel sidebar"
              onPress={closeSidebar}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        </Animated.View>
      </View>

      <AddChannelModal
        visible={addOpen}
        onClose={() => setAddOpen(false)}
        onAdded={closeSidebar}
      />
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
    zIndex: 1,
  },
  chatShell: {
    flex: 1,
    width: '100%',
    zIndex: 2,
    borderTopWidth: 1,
  },
  chatContent: {
    flex: 1,
  },
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 5,
  },
})
