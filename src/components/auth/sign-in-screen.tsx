import { Image } from 'expo-image'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Radius, Spacing, Fonts } from '@/constants/theme'
import { useTwitchAuth } from '@/hooks/twitch/use-twitch-auth'
import { useTheme } from '@/hooks/use-theme'
import {
  isTwitchOAuthConfigured,
  openTwitchDeviceVerification,
} from '@/lib/twitch/twitch-oauth'

export function SignInScreen() {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const {
    signIn,
    cancelSignIn,
    isAuthenticating,
    deviceAuth,
    error,
    isHydrating,
  } = useTwitchAuth()
  const configured = isTwitchOAuthConfigured()

  if (isHydrating) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.chatBackground }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    )
  }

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
        {deviceAuth ? (
          <View
            style={[
              styles.deviceCard,
              {
                backgroundColor: colors.background,
                borderColor: colors.chromeButtonBorder,
              },
            ]}>
            <Text style={[styles.deviceLabel, { color: colors.textSecondary }]}>
              Enter this code on Twitch
            </Text>
            <Text style={[styles.deviceCode, { color: colors.text }]}>
              {deviceAuth.userCode}
            </Text>
            <Text style={[styles.deviceHint, { color: colors.textSecondary }]}>
              Waiting for approval in your browser…
            </Text>
            <Pressable
              onPress={() => {
                void openTwitchDeviceVerification(deviceAuth.verificationUri)
              }}
              style={({ pressed }) => [
                styles.secondaryButton,
                {
                  borderColor: colors.border,
                  opacity: pressed ? 0.75 : 1,
                },
              ]}>
              <Text style={[styles.secondaryLabel, { color: colors.text }]}>
                Open Twitch again
              </Text>
            </Pressable>
            <Pressable onPress={cancelSignIn} style={styles.cancel}>
              <Text style={[styles.cancelLabel, { color: colors.destructive }]}>
                Cancel
              </Text>
            </Pressable>
          </View>
        ) : (
          <Pressable
            onPress={() => {
              void signIn()
            }}
            disabled={isAuthenticating || !configured}
            style={({ pressed }) => [
              styles.button,
              {
                backgroundColor: colors.shineBase,
                borderColor: colors.shine,
                experimental_backgroundImage: `linear-gradient(to bottom, ${colors.shineBase}, ${colors.shine}, ${colors.shineBase})`,
                opacity: pressed || isAuthenticating || !configured ? 0.75 : 1,
              },
            ]}>
            {isAuthenticating ? (
              <ActivityIndicator color={colors.primaryForeground} />
            ) : (
              <Text
                style={[
                  styles.buttonLabel,
                  { color: colors.primaryForeground },
                ]}>
                Sign in with Twitch
              </Text>
            )}
          </Pressable>
        )}

        {!configured ? (
          <Text style={[styles.hint, { color: colors.destructive }]}>
            Set EXPO_PUBLIC_TWITCH_CLIENT_ID to enable login.
          </Text>
        ) : (
          <Text style={[styles.hint, { color: colors.textSecondary }]}>
            You'll approve Pocket on twitch.tv with a short code. Nothing is
            stored except on this device.
          </Text>
        )}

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
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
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
  deviceCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.lg,
    padding: Spacing.four,
    gap: Spacing.two,
    alignItems: 'center',
  },
  deviceLabel: {
    fontSize: 13,
    fontFamily: Fonts.semiBold,
  },
  deviceCode: {
    fontSize: 36,
    fontFamily: Fonts.extraBold,
    letterSpacing: 4,
    fontVariant: ['tabular-nums'],
  },
  deviceHint: {
    fontSize: 13,
    textAlign: 'center',
    fontFamily: Fonts.regular,
  },
  secondaryButton: {
    marginTop: Spacing.two,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  secondaryLabel: {
    fontFamily: Fonts.semiBold,
    fontSize: 14,
  },
  cancel: {
    paddingVertical: Spacing.two,
  },
  cancelLabel: {
    fontFamily: Fonts.semiBold,
    fontSize: 14,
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
