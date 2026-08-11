import { useNavigation } from 'expo-router'
import { Image } from 'expo-image'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { useTheme } from '@/hooks/use-theme'
import { Fonts } from '@/constants/theme'
import type { TwitchChannel } from '@/lib/peepochat/config'

const FALLBACK_AVATAR =
  'https://static-cdn.jtvnw.net/user-default-pictures-uv/294c98b6-e7ac-11e9-8b5c-784f43822e80-profile_image-70x70.png'

type Props = {
  channel: TwitchChannel | null
}

type DrawerNav = {
  openDrawer: () => void
}

export function ChannelHeaderAvatar({ channel }: Props) {
  const navigation = useNavigation()
  const colors = useTheme()

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Open channel sidebar"
      onPress={() => {
        ;(navigation as unknown as DrawerNav).openDrawer()
      }}
      hitSlop={8}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
      <Image
        source={{ uri: channel?.profileImageUrl || FALLBACK_AVATAR }}
        style={[styles.avatar, { borderColor: colors.border }]}
        contentFit="cover"
      />
    </Pressable>
  )
}

export function ChannelHeaderTitle({ title }: { title: string }) {
  const colors = useTheme()

  return (
    <View style={styles.titleWrap}>
      <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
        {title}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  button: {
    marginLeft: 4,
  },
  pressed: {
    opacity: 0.75,
  },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  titleWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    maxWidth: 220,
  },
  title: {
    fontSize: 16,
    fontFamily: Fonts.bold,
  },
})
