import { useFonts } from '@expo-google-fonts/outfit'
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router'
import * as NavigationBar from 'expo-navigation-bar'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import * as SystemUI from 'expo-system-ui'
import { useEffect, useState } from 'react'
import { Platform } from 'react-native'
import { KeyboardProvider } from 'react-native-keyboard-controller'

import { Fonts } from '@/constants/theme'
import { outfitFontMap } from '@/constants/fonts'
import { PeepochatProvider, usePeepochat } from '@/context/peepochat-context'
import { PerformanceProvider } from '@/context/performance-context'
import { useBackgroundConnection } from '@/hooks/chat/use-background-connection'
import { useChatSession } from '@/hooks/chat/use-chat'
import { useNotifications } from '@/hooks/chat/use-notifications'
import { useResolvedScheme, useTheme } from '@/hooks/use-theme'
import { applyOutfitDefaults } from '@/lib/fonts/apply-outfit'
import { syncDisplayMetrics } from '../../modules/display-metrics'

SplashScreen.preventAutoHideAsync()
applyOutfitDefaults()

function SplashController({ fontsReady }: { fontsReady: boolean }) {
  const { isHydrating } = usePeepochat()

  useEffect(() => {
    if (fontsReady && !isHydrating) {
      void SplashScreen.hideAsync()
    }
  }, [fontsReady, isHydrating])

  return null
}

function SystemChrome() {
  const colorScheme = useResolvedScheme()
  const colors = useTheme()

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(colors.background)
    if (Platform.OS === 'android') {
      NavigationBar.setStyle(colorScheme === 'dark' ? 'light' : 'dark')
    }
  }, [colorScheme, colors.background])

  return <StatusBar style={colorScheme === 'dark' ? 'light' : 'dark'} />
}

function ChatSession() {
  useChatSession()
  useBackgroundConnection()
  useNotifications()
  return null
}

function RootNavigator({ fontsReady }: { fontsReady: boolean }) {
  const { account, isHydrating, setupComplete } = usePeepochat()
  const ready = Boolean(account?.accessToken) && setupComplete

  if (!fontsReady || isHydrating) {
    return null
  }

  return (
    <>
      <ChatSession />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={ready}>
          <Stack.Screen name="(app)" />
        </Stack.Protected>
        <Stack.Protected guard={!ready}>
          <Stack.Screen name="onboarding" />
        </Stack.Protected>
      </Stack>
    </>
  )
}

export default function RootLayout() {
  // When Android recreates the activity (moving to DeX), React Native resets its
  // metrics and starts rendering before native code can correct them. Text
  // measured in between would stay cached at the wrong size.
  useState(syncDisplayMetrics)
  const colorScheme = useResolvedScheme()
  const colors = useTheme()
  const [fontsLoaded, fontError] = useFonts(outfitFontMap)
  const fontsReady = fontsLoaded || Boolean(fontError)

  const navigationTheme = {
    ...(colorScheme === 'dark' ? DarkTheme : DefaultTheme),
    colors: {
      ...(colorScheme === 'dark' ? DarkTheme.colors : DefaultTheme.colors),
      primary: colors.primary,
      background: colors.chatBackground,
      card: colors.background,
      text: colors.text,
      border: colors.border,
      notification: colors.live,
    },
    fonts: {
      ...(colorScheme === 'dark' ? DarkTheme.fonts : DefaultTheme.fonts),
      regular: {
        fontFamily: Fonts.regular,
        fontWeight: '400' as const,
      },
      medium: {
        fontFamily: Fonts.medium,
        fontWeight: '500' as const,
      },
      bold: {
        fontFamily: Fonts.bold,
        fontWeight: '700' as const,
      },
      heavy: {
        fontFamily: Fonts.extraBold,
        fontWeight: '800' as const,
      },
    },
  }

  return (
    <KeyboardProvider>
      <PeepochatProvider>
        <PerformanceProvider>
          <ThemeProvider value={navigationTheme}>
            <SystemChrome />
            <SplashController fontsReady={fontsReady} />
            <RootNavigator fontsReady={fontsReady} />
          </ThemeProvider>
        </PerformanceProvider>
      </PeepochatProvider>
    </KeyboardProvider>
  )
}
