import { Image } from 'expo-image'
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native'

import { Fonts } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'

/** Channel picture, or the first two letters of the login (as Peepochat does). */
export function ChannelAvatar({
  login,
  uri,
  size,
  live = false,
  style,
}: {
  login: string
  uri?: string | null
  size: number
  /** Draws a red ring inside `size`, around a smaller picture. */
  live?: boolean
  /** Applies to the picture's circle, e.g. to change its corner radius. */
  style?: StyleProp<ViewStyle>
}) {
  const colors = useTheme()
  const ring = size >= 40 ? 3 : 2
  const inset = live ? ring + (size >= 40 ? 2 : 1.5) : 0
  const inner = size - inset * 2
  // The tree is the same live or not, so the picture never remounts when
  // the ring comes and goes (on Android a remounted image could stay blank).
  return (
    <View style={{ width: size, height: size }}>
      <View
        style={[
          styles.root,
          {
            top: inset,
            left: inset,
            width: inner,
            height: inner,
            borderRadius: inner / 2,
            backgroundColor: colors.backgroundElement,
          },
          style,
        ]}>
        {uri ? (
          <Image
            source={uri}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={120}
          />
        ) : (
          <Text style={[styles.initials, { color: colors.chatLink, fontSize: inner * 0.32 }]}>
            {login.slice(0, 2).toUpperCase()}
          </Text>
        )}
      </View>
      {live ? (
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { borderRadius: size / 2, borderWidth: ring, borderColor: colors.live },
          ]}
        />
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: {
    fontFamily: Fonts.bold,
  },
})
