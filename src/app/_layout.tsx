import { useFonts } from '@expo-google-fonts/outfit'
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router'
import * as NavigationBar from 'expo-navigation-bar'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import * as SystemUI from 'expo-system-ui'
import { useEffect } from 'react'
import { Platform, useColorScheme as useSystemScheme } from 'react-native'
import { KeyboardProvider } from 'react-native-keyboard-controller'

import { Fonts, Colors } from '@/constants/theme'
import { outfitFontMap } from '@/constants/fonts'
import { PeepochatProvider, usePeepochat } from '@/context/peepochat-context'
import { useBackgroundConnection } from '@/hooks/chat/use-background-connection'
import { useChatSession } from '@/hooks/chat/use-chat'
import { useNotifications } from '@/hooks/chat/use-notifications'
import { applyOutfitDefaults } from '@/lib/fonts/apply-outfit'

SplashScreen.preventAutoHideAsync()
applyOutfitDefaults()

/** Dark unless the system explicitly asks for light, like Peepochat. */
function useColorScheme(): 'light' | 'dark' {
  return useSystemScheme() === 'light' ? 'light' : 'dark'
}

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
  const colorScheme = useColorScheme()
  const colors = Colors[colorScheme]

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(colors.background)
    if (Platform.OS === 'android') {
      NavigationBar.setStyle(colorScheme)
    }
  }, [colorScheme, colors.background])

  return <StatusBar style={colorScheme === 'dark' ? 'light' : 'dark'} />
}

/**
 * Chat connections, notifications, and the background service. Lives at the root, above the
 * screens, so it survives navigation and only stops on sign-out.
 */
function ChatSession() {
  useChatSession()
  useBackgroundConnection()
  useNotifications()
  return null
}

function RootNavigator({ fontsReady }: { fontsReady: boolean }) {
  const { account, isHydrating } = usePeepochat()
  const signedIn = Boolean(account?.accessToken)

  if (!fontsReady || isHydrating) {
    return null
  }

  return (
    <>
      <ChatSession />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="(app)" />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="sign-in" />
        </Stack.Protected>
      </Stack>
    </>
  )
}

export default function RootLayout() {
  const colorScheme = useColorScheme()
  const colors = Colors[colorScheme]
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
        <ThemeProvider value={navigationTheme}>
          <SystemChrome />
          <SplashController fontsReady={fontsReady} />
          <RootNavigator fontsReady={fontsReady} />
        </ThemeProvider>
      </PeepochatProvider>
    </KeyboardProvider>
  )
}
