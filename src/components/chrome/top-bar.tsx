import { Image } from 'expo-image'
import { SymbolView } from 'expo-symbols'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Animated, {
  Extrapolation,
  interpolate,
  type SharedValue,
  useAnimatedStyle,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import {
  SIDEBAR_RAIL_WIDTH,
  TOP_BAR_BUTTON_SIZE,
  TOP_BAR_HEIGHT,
} from '@/components/chrome/constants'
import { Fonts, Spacing } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'
import type { TwitchChannel } from '@/lib/peepochat/config'

const FALLBACK_AVATAR =
  'https://static-cdn.jtvnw.net/user-default-pictures-uv/294c98b6-e7ac-11e9-8b5c-784f43822e80-profile_image-70x70.png'

type Props = {
  channel: TwitchChannel | null
  progress: SharedValue<number>
  onToggleSidebar: () => void
  onEllipsisPress: () => void
}

export function TopBar({
  channel,
  progress,
  onToggleSidebar,
  onEllipsisPress,
}: Props) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const title = channel
    ? channel.displayName || channel.login
    : 'Peepochat Pocket'

  const menuIconStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.5], [1, 0], Extrapolation.CLAMP),
    transform: [
      {
        rotate: `${interpolate(progress.value, [0, 1], [0, 90], Extrapolation.CLAMP)}deg`,
      },
    ],
  }))

  const closeIconStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0.5, 1], [0, 1], Extrapolation.CLAMP),
    transform: [
      {
        rotate: `${interpolate(progress.value, [0, 1], [-90, 0], Extrapolation.CLAMP)}deg`,
      },
    ],
  }))

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: colors.sidebar,
          paddingTop: insets.top,
        },
      ]}>
      <View style={styles.row}>
        <View style={styles.menuSlot}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Toggle channel sidebar"
            hitSlop={8}
            onPress={onToggleSidebar}
            style={({ pressed }) => [
              styles.iconButton,
              {
                backgroundColor: colors.chromeButton,
                borderColor: colors.chromeButtonBorder,
                opacity: pressed ? 0.85 : 1,
              },
            ]}>
            <Animated.View style={[styles.iconLayer, menuIconStyle]}>
              <SymbolView
                name={{
                  ios: 'line.3.horizontal',
                  android: 'menu',
                  web: 'menu',
                }}
                size={20}
                weight="medium"
                tintColor={colors.text}
              />
            </Animated.View>
            <Animated.View style={[styles.iconLayer, closeIconStyle]}>
              <SymbolView
                name={{
                  ios: 'xmark',
                  android: 'close',
                  web: 'close',
                }}
                size={20}
                weight="medium"
                tintColor={colors.text}
              />
            </Animated.View>
          </Pressable>
        </View>

        <View style={styles.center}>
          <Image
            source={{ uri: channel?.profileImageUrl || FALLBACK_AVATAR }}
            style={[styles.avatar, { borderColor: colors.border }]}
            contentFit="cover"
          />
          <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
            {title}
          </Text>
        </View>

        <View style={styles.ellipsisSlot}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Account menu"
            hitSlop={8}
            onPress={onEllipsisPress}
            style={({ pressed }) => [
              styles.iconButton,
              {
                backgroundColor: colors.chromeButton,
                borderColor: colors.chromeButtonBorder,
                opacity: pressed ? 0.85 : 1,
              },
            ]}>
            <SymbolView
              name={{
                ios: 'ellipsis',
                android: 'more_horiz',
                web: 'more_horiz',
              }}
              size={20}
              weight="medium"
              tintColor={colors.text}
            />
          </Pressable>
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
  menuSlot: {
    width: SIDEBAR_RAIL_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ellipsisSlot: {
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
    paddingHorizontal: Spacing.one,
  },
  avatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  title: {
    fontSize: 16,
    fontFamily: Fonts.bold,
    maxWidth: 180,
  },
})
