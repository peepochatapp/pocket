import { useEffect, useRef, type ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  LayoutAnimationConfig,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  ZoomIn,
  ZoomOut,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { ChannelAvatar } from '@/components/chrome/channel-avatar'
import {
  SIDEBAR_RAIL_WIDTH,
  TOP_BAR_BUTTON_SIZE,
  TOP_BAR_HEIGHT,
} from '@/components/chrome/constants'
import { Icon } from '@/components/ui/icon'
import { Fonts, Spacing } from '@/constants/theme'
import { useCountBounce } from '@/hooks/use-count-bounce'
import { useTheme } from '@/hooks/use-theme'
import type { TwitchChannel } from '@/lib/peepochat/config'

type Props = {
  channel: TwitchChannel | null
  /** The channel is streaming right now. */
  live: boolean
  progress: SharedValue<number>
  /** Settled sidebar state; decides what the right-hand button does. */
  sidebarOpen: boolean
  /** Someone pinged the user in a channel they aren't looking at. */
  hasPings: boolean
  /** Unread notifications for the bell's badge. */
  notificationCount: number
  onToggleSidebar: () => void
  onChannelPress: () => void
  onNotificationsPress: () => void
  onSearchPress: () => void
  onSettingsPress: () => void
}

// Space between the search and settings buttons. The settings button sits
// centred in its slot, so pull search right to close the gap.
const BUTTON_GAP = Spacing.two + 2
const SLOT_INSET = (SIDEBAR_RAIL_WIDTH - TOP_BAR_BUTTON_SIZE) / 2
const BADGE_IN = ZoomIn.duration(180)
const BADGE_OUT = ZoomOut.duration(140)
const SWAP = { duration: 220, easing: Easing.out(Easing.cubic) }

export function formatViewers(count: number) {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
  if (count >= 1_000) return `${(count / 1_000).toFixed(1).replace(/\.0$/, '')}K`
  return String(count)
}

function ChromeButton({
  label,
  onPress,
  children,
}: {
  label: string
  onPress: () => void
  children: ReactNode
}) {
  const colors = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [
        styles.iconButton,
        {
          backgroundColor: pressed ? colors.backgroundSelected : colors.chromeButton,
          borderColor: colors.chromeButtonBorder,
        },
      ]}>
      {children}
    </Pressable>
  )
}

/** Fades one icon out and the other in as the sidebar opens, with a quarter turn. */
function useSwapStyles(progress: SharedValue<number>) {
  const closedStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), [0, 0.5], [1, 0], Extrapolation.CLAMP),
    transform: [{ rotate: `${interpolate(progress.get(), [0, 1], [0, 90], Extrapolation.CLAMP)}deg` }],
  }))
  const openStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), [0.5, 1], [0, 1], Extrapolation.CLAMP),
    transform: [{ rotate: `${interpolate(progress.get(), [0, 1], [-90, 0], Extrapolation.CLAMP)}deg` }],
  }))
  return [closedStyle, openStyle] as const
}

/**
 * Sidebar closed: menu, channel, notifications. Open: close, then search and
 * settings on the right. Each slot cross-fades as the sidebar moves.
 */
export function TopBar({
  channel,
  live,
  progress,
  sidebarOpen,
  hasPings,
  notificationCount,
  onToggleSidebar,
  onChannelPress,
  onNotificationsPress,
  onSearchPress,
  onSettingsPress,
}: Props) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const title = channel ? channel.displayName || channel.login : 'Peepochat Pocket'

  const [menuIconStyle, closeIconStyle] = useSwapStyles(progress)
  const [bellIconStyle, gearIconStyle] = useSwapStyles(progress)

  // Switching channels fades the new name and picture in, rising slightly.
  const swap = useSharedValue(1)
  const login = channel?.login ?? null
  const shownLogin = useRef(login)
  useEffect(() => {
    if (shownLogin.current === login) return
    shownLogin.current = login
    swap.set(0)
    swap.set(withTiming(1, SWAP))
  }, [login, swap])

  const closedFade = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), [0, 0.5], [1, 0], Extrapolation.CLAMP),
  }))
  const channelStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), [0, 0.5], [1, 0], Extrapolation.CLAMP) * swap.get(),
    transform: [
      {
        translateY:
          interpolate(progress.get(), [0, 1], [0, -8], Extrapolation.CLAMP) + (1 - swap.get()) * 6,
      },
    ],
  }))
  const badgeBounce = useCountBounce(notificationCount)
  const searchStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), [0.5, 1], [0, 1], Extrapolation.CLAMP),
    transform: [{ scale: interpolate(progress.get(), [0.5, 1], [0.85, 1], Extrapolation.CLAMP) }],
  }))

  const badge = notificationCount > 99 ? '99+' : String(notificationCount)

  return (
    <View
      style={[
        styles.root,
        { backgroundColor: colors.sidebar, paddingTop: insets.top },
      ]}>
      {/* Badges already showing at launch appear without animating. */}
      <LayoutAnimationConfig skipEntering>
        <View style={styles.row}>
          <View style={styles.slot}>
            <ChromeButton
              label={sidebarOpen ? 'Close channel sidebar' : hasPings ? 'Open channel sidebar, new pings' : 'Open channel sidebar'}
              onPress={onToggleSidebar}>
              <Animated.View style={[styles.iconLayer, menuIconStyle]}>
                <Icon name="menu" size={22} color={colors.text} />
              </Animated.View>
              <Animated.View style={[styles.iconLayer, closeIconStyle]}>
                <Icon name="close" size={22} color={colors.text} />
              </Animated.View>
            </ChromeButton>
            {hasPings ? (
              <Animated.View entering={BADGE_IN} exiting={BADGE_OUT} pointerEvents="none" style={styles.dot}>
                <Animated.View
                  style={[styles.dotBody, { backgroundColor: colors.ping, borderColor: colors.sidebar }, closedFade]}
                />
              </Animated.View>
            ) : null}
          </View>

          <View style={styles.center}>
            <Animated.View style={[styles.centerLayer, channelStyle]} pointerEvents={sidebarOpen ? 'none' : 'box-none'}>
              <Pressable
                disabled={!channel || sidebarOpen}
                onPress={onChannelPress}
                accessibilityRole="button"
                accessibilityLabel={channel ? `Manage ${title}${live ? ', live' : ''}` : undefined}
                accessibilityElementsHidden={sidebarOpen}
                importantForAccessibility={sidebarOpen ? 'no-hide-descendants' : 'auto'}
                hitSlop={8}
                style={({ pressed }) => [styles.channelButton, pressed && styles.pressed]}>
                {channel ? (
                  <ChannelAvatar login={channel.login} uri={channel.profileImageUrl} size={34} live={live} reserveRing />
                ) : null}
                <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
                  {title}
                </Text>
                {channel && live ? (
                  <View style={[styles.livePill, { backgroundColor: colors.live }]}>
                    <Text style={styles.livePillText}>LIVE</Text>
                  </View>
                ) : null}
              </Pressable>
            </Animated.View>
            <Animated.View
              style={[styles.centerLayer, styles.searchLayer, searchStyle]}
              pointerEvents={sidebarOpen ? 'box-none' : 'none'}
              accessibilityElementsHidden={!sidebarOpen}
              importantForAccessibility={sidebarOpen ? 'auto' : 'no-hide-descendants'}>
              <ChromeButton label="Search messages" onPress={onSearchPress}>
                <Icon name="search" size={22} color={colors.text} />
              </ChromeButton>
            </Animated.View>
          </View>

          <View style={styles.slot}>
            <ChromeButton
              label={
                sidebarOpen
                  ? 'Settings'
                  : notificationCount > 0
                    ? `Notifications, ${notificationCount} unread`
                    : 'Notifications'
              }
              onPress={sidebarOpen ? onSettingsPress : onNotificationsPress}>
              <Animated.View style={[styles.iconLayer, bellIconStyle]}>
                <Icon name="bell" size={22} color={colors.text} />
              </Animated.View>
              <Animated.View style={[styles.iconLayer, gearIconStyle]}>
                <Icon name="settings" size={22} color={colors.text} />
              </Animated.View>
            </ChromeButton>
            {notificationCount > 0 ? (
              <Animated.View entering={BADGE_IN} exiting={BADGE_OUT} pointerEvents="none" style={styles.badge}>
                <Animated.View
                  style={[
                    styles.badgeBody,
                    { backgroundColor: colors.primary, borderColor: colors.sidebar },
                    closedFade,
                    badgeBounce,
                  ]}>
                  <Text style={[styles.badgeText, { color: colors.primaryForeground }]}>{badge}</Text>
                </Animated.View>
              </Animated.View>
            ) : null}
          </View>
        </View>
      </LayoutAnimationConfig>
    </View>
  )
}

const styles = StyleSheet.create({
  root: {
    zIndex: 2,
  },
  row: {
    height: TOP_BAR_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
  },
  slot: {
    width: SIDEBAR_RAIL_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconButton: {
    width: TOP_BAR_BUTTON_SIZE,
    height: TOP_BAR_BUTTON_SIZE,
    borderRadius: TOP_BAR_BUTTON_SIZE / 2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconLayer: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: {
    flex: 1,
    alignSelf: 'stretch',
  },
  centerLayer: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchLayer: {
    alignItems: 'flex-end',
    right: BUTTON_GAP - SLOT_INSET,
  },
  // Both sit on the button's top-right edge, like the mockup.
  dot: {
    position: 'absolute',
    top: (TOP_BAR_HEIGHT - TOP_BAR_BUTTON_SIZE) / 2 - 1,
    right: (SIDEBAR_RAIL_WIDTH - TOP_BAR_BUTTON_SIZE) / 2 - 1,
  },
  dotBody: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
  },
  badge: {
    position: 'absolute',
    top: (TOP_BAR_HEIGHT - TOP_BAR_BUTTON_SIZE) / 2 - 5,
    right: (SIDEBAR_RAIL_WIDTH - TOP_BAR_BUTTON_SIZE) / 2 - 7,
  },
  badgeBody: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontSize: 10,
    lineHeight: 13,
    fontFamily: Fonts.semiBold,
    fontVariant: ['tabular-nums'],
  },
  channelButton: {
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.one,
  },
  pressed: {
    opacity: 0.6,
  },
  title: {
    flexShrink: 1,
    fontSize: 17,
    fontFamily: Fonts.bold,
  },
  livePill: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  livePillText: {
    color: '#FFFFFF',
    fontSize: 10,
    lineHeight: 13,
    letterSpacing: 0.4,
    fontFamily: Fonts.bold,
  },
})
