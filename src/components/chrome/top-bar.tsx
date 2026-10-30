import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Animated, {
  Extrapolation,
  interpolate,
  type SharedValue,
  useAnimatedStyle,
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
import { useTheme } from '@/hooks/use-theme'
import type { TwitchChannel } from '@/lib/peepochat/config'
import type { TwitchLiveStream } from '@/lib/twitch/twitch-api'

type Props = {
  channel: TwitchChannel | null
  live: TwitchLiveStream | null
  progress: SharedValue<number>
  onToggleSidebar: () => void
  onMenuPress: () => void
}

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

export function TopBar({ channel, live, progress, onToggleSidebar, onMenuPress }: Props) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const title = channel ? channel.displayName || channel.login : 'Peepochat Pocket'

  const menuIconStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), [0, 0.5], [1, 0], Extrapolation.CLAMP),
    transform: [{ rotate: `${interpolate(progress.get(), [0, 1], [0, 90], Extrapolation.CLAMP)}deg` }],
  }))

  const closeIconStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), [0.5, 1], [0, 1], Extrapolation.CLAMP),
    transform: [{ rotate: `${interpolate(progress.get(), [0, 1], [-90, 0], Extrapolation.CLAMP)}deg` }],
  }))

  return (
    <View
      style={[
        styles.root,
        { backgroundColor: colors.sidebar, paddingTop: insets.top },
      ]}>
      <View style={styles.row}>
        <View style={styles.slot}>
          <ChromeButton label="Toggle channel sidebar" onPress={onToggleSidebar}>
            <Animated.View style={[styles.iconLayer, menuIconStyle]}>
              <Icon name="menu" size={22} color={colors.text} />
            </Animated.View>
            <Animated.View style={[styles.iconLayer, closeIconStyle]}>
              <Icon name="close" size={22} color={colors.text} />
            </Animated.View>
          </ChromeButton>
        </View>

        <View style={styles.center}>
          {channel ? (
            <View>
              <ChannelAvatar
                login={channel.login}
                uri={channel.profileImageUrl}
                size={28}
                style={live ? [styles.liveRing, { borderColor: colors.live }] : undefined}
              />
            </View>
          ) : null}
          <View style={styles.titleBlock}>
            <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
              {title}
            </Text>
            {live ? (
              <Text style={[styles.subtitle, { color: colors.textSecondary }]} numberOfLines={1}>
                <Text style={{ color: colors.live }}>● </Text>
                {formatViewers(live.viewerCount)} watching
                {live.gameName ? ` · ${live.gameName}` : ''}
              </Text>
            ) : null}
          </View>
        </View>

        <View style={styles.slot}>
          <ChromeButton label="Menu" onPress={onMenuPress}>
            <Icon name="more" size={22} color={colors.text} />
          </ChromeButton>
        </View>
      </View>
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
  },
  liveRing: {
    borderWidth: 2,
  },
  titleBlock: {
    flexShrink: 1,
    alignItems: 'flex-start',
  },
  title: {
    fontSize: 17,
    fontFamily: Fonts.bold,
  },
  subtitle: {
    fontSize: 11,
    fontFamily: Fonts.medium,
    marginTop: -1,
  },
})
