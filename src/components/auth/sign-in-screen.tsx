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
        <Text style={[styles.brand, { color: colors.primary }]}>Peepochat</Text>
        <Text style={[styles.title, { color: colors.text }]}>Pocket</Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          Twitch chat for your phone — channels in a sidebar, messages that stay
          readable.
        </Text>
      </View>

      <View style={styles.actions}>
        {deviceAuth ? (
          <View
            style={[
              styles.deviceCard,
              {
                backgroundColor: colors.backgroundElement,
                borderColor: colors.border,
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
                backgroundColor: colors.primary,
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
            Pocket uses Twitch Device Code login on mobile — no OAuth redirect
            URI required. Confirm Device Code Grant is enabled for this Client
            ID in the Twitch Developer Console.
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
  brand: {
    fontSize: 42,
    fontFamily: Fonts.extraBold,
    letterSpacing: -1,
  },
  title: {
    fontSize: 28,
    fontFamily: Fonts.semiBold,
    marginTop: -4,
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
