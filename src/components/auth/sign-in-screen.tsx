import { Image } from 'expo-image'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Radius, Spacing, Fonts } from '@/constants/theme'
import { useTwitchSignIn } from '@/hooks/twitch/use-twitch-sign-in'
import { useTheme } from '@/hooks/use-theme'

export function SignInScreen() {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const { signIn, status, error } = useTwitchSignIn()
  const busy = status !== 'idle'

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: colors.chatBackground,
          paddingTop: insets.top + Spacing.six,
          paddingBottom: insets.bottom + Spacing.four,
        },
      ]}>
      <View style={styles.hero}>
        <Image source={require('@/../assets/images/splash-icon.png')} style={styles.logo} contentFit="contain" />
        <Text style={[styles.brand, { color: colors.text }]}>
          Peepochat <Text style={{ color: colors.chatLink }}>Pocket</Text>
        </Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          All your Twitch chats in one place. Switch channels from the sidebar,
          with 7TV, BTTV, and FFZ emotes built in.
        </Text>
      </View>

      <View style={styles.actions}>
        <Pressable
          onPress={() => {
            void signIn()
          }}
          disabled={busy}
          style={({ pressed }) => [
            styles.button,
            {
              backgroundColor: colors.shineBase,
              borderColor: colors.shine,
              experimental_backgroundImage: `linear-gradient(to bottom, ${colors.shineBase}, ${colors.shine}, ${colors.shineBase})`,
              opacity: pressed || busy ? 0.75 : 1,
            },
          ]}>
          {busy ? (
            <ActivityIndicator color={colors.primaryForeground} />
          ) : (
            <Text style={[styles.buttonLabel, { color: colors.primaryForeground }]}>
              Sign in with Twitch
            </Text>
          )}
        </Pressable>

        <Text style={[styles.hint, { color: colors.textSecondary }]}>
          {status === 'finishing'
            ? 'Signing you in…'
            : 'Pocket signs in through Peepochat, so Twitch will ask you to authorize Peepochat. Nothing is stored except on this device.'}
        </Text>

        {error ? (
          <Text style={[styles.error, { color: colors.destructive }]}>
            {error}
          </Text>
        ) : null}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    paddingHorizontal: Spacing.four,
    justifyContent: 'space-between',
  },
  hero: {
    gap: Spacing.two,
  },
  logo: {
    width: 64,
    height: 64,
    marginBottom: Spacing.three,
  },
  brand: {
    fontSize: 34,
    fontFamily: Fonts.extraBold,
    letterSpacing: -0.8,
  },
  subtitle: {
    fontSize: 16,
    lineHeight: 22,
    marginTop: Spacing.two,
    maxWidth: 320,
    fontFamily: Fonts.regular,
  },
  actions: {
    gap: Spacing.three,
  },
  button: {
    borderWidth: 1,
    overflow: 'hidden',
    borderRadius: Radius.lg,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
  },
  buttonLabel: {
    fontSize: 16,
    fontFamily: Fonts.bold,
  },
  hint: {
    fontSize: 12,
    lineHeight: 18,
    fontFamily: Fonts.regular,
  },
  error: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: Fonts.regular,
  },
})
