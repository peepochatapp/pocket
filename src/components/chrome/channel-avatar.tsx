import { Image } from 'expo-image'
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native'

import { Fonts } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'

/** Channel picture, or the first two letters of the login (as Peepochat does). */
export function ChannelAvatar({
  login,
  uri,
  size,
  style,
}: {
  login: string
  uri?: string | null
  size: number
  style?: StyleProp<ViewStyle>
}) {
  const colors = useTheme()
  return (
    <View
      style={[
        styles.root,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: colors.backgroundElement },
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
        <Text style={[styles.initials, { color: colors.chatLink, fontSize: size * 0.32 }]}>
          {login.slice(0, 2).toUpperCase()}
        </Text>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  root: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: {
    fontFamily: Fonts.bold,
  },
})
