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

type Props = {
  channel: TwitchChannel | null
  progress: SharedValue<number>
  onToggleSidebar: () => void
  onChannelPress: () => void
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

export function TopBar({ channel, progress, onToggleSidebar, onChannelPress, onMenuPress }: Props) {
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
          <Pressable
            disabled={!channel}
            onPress={onChannelPress}
            accessibilityRole="button"
            accessibilityLabel={channel ? `Manage ${title}` : undefined}
            hitSlop={8}
            style={({ pressed }) => [styles.channelButton, pressed && styles.pressed]}>
            {channel ? (
              <ChannelAvatar login={channel.login} uri={channel.profileImageUrl} size={28} />
            ) : null}
            <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
              {title}
            </Text>
          </Pressable>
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
    alignItems: 'center',
    justifyContent: 'center',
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
})
