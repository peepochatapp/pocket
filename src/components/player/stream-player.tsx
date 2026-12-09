import * as Crypto from 'expo-crypto'
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake'
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import {
  ActivityIndicator,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'
import { WebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview'

import { formatViewers } from '@/components/chrome/top-bar'
import { Icon, type IconName } from '@/components/ui/icon'
import { Sheet } from '@/components/ui/sheet'
import { Fonts, PressedOpacity, Radius, Spacing } from '@/constants/theme'
import { useLiveStream } from '@/hooks/chat/use-chat'
import { useTheme } from '@/hooks/use-theme'
import type { PlayerBackgroundBehavior } from '@/lib/peepochat/config'
import {
  configurePictureInPicture,
  enterPictureInPicture,
  isPictureInPictureSupported,
  onPictureInPictureDismissed,
  onWindowVisibilityChange,
} from '@/lib/player/stream-window'
import {
  AUTO_QUALITY,
  buildPlayerHtml,
  EMBED_PARENT_URL,
  parsePlayerMessage,
  TWITCH_PLAYER_ORIGIN,
  PlayerCommand,
  playerCommandScript,
  qualityLabel,
  type PlayerCommandId,
  type PlayerQuality,
  type PlayerState,
} from '@/lib/player/twitch-embed'
import { showSnackbar } from '@/lib/ui/snackbar'

export type StreamPlayerMode = 'inline' | 'fullscreen' | 'pip'

type Props = {
  login: string
  title: string
  mode: StreamPlayerMode
  style: StyleProp<ViewStyle>
  backgroundBehavior: PlayerBackgroundBehavior
  chatVisible: boolean
  chatAvailable: boolean
  canOpenChat: boolean
  edgeInsets: { left: number; right: number }
  onClose: () => void
  onToggleFullscreen: () => void
  onToggleChat: () => void
  onOpenChat: () => void
}

type ShouldStartLoadRequest = Parameters<
  NonNullable<WebViewProps['onShouldStartLoadWithRequest']>
>[0]
type OpenWindowEvent = Parameters<NonNullable<WebViewProps['onOpenWindow']>>[0]

const CONTROLS_TIMEOUT_MS = 3500
const STARTUP_TIMEOUT_MS = 20_000
const ALLOWED_NAVIGATION = [EMBED_PARENT_URL, `${TWITCH_PLAYER_ORIGIN}/`, 'about:', 'data:']
const KEEP_AWAKE_TAG = 'pocket-player'
const CONTROL_COLOR = '#FFFFFF'
const FADE_IN = FadeIn.duration(150)
const FADE_OUT = FadeOut.duration(200)

function isActive(state: PlayerState | null) {
  return state?.playback === 'Playing' || state?.playback === 'Buffering'
}

export function StreamPlayer({
  login,
  title,
  mode,
  style,
  backgroundBehavior,
  chatVisible,
  chatAvailable,
  canOpenChat,
  edgeInsets,
  onClose,
  onToggleFullscreen,
  onToggleChat,
  onOpenChat,
}: Props) {
  const webRef = useRef<ComponentRef<typeof WebView>>(null)
  const [webKey, setWebKey] = useState(0)
  const [state, setState] = useState<PlayerState | null>(null)
  const [failed, setFailed] = useState(false)
  const [connected, setConnected] = useState(false)
  const [mutedOverride, setMutedOverride] = useState<boolean | null>(null)
  const [controlsShown, setControlsShown] = useState(true)
  const [interaction, setInteraction] = useState(0)
  const [qualityOpen, setQualityOpen] = useState(false)
  const [pipSupported] = useState(isPictureInPictureSupported)
  const live = useLiveStream(login)
  const [token, setToken] = useState(Crypto.randomUUID)
  const html = useMemo(() => buildPlayerHtml(login, token), [login, token])

  const active = isActive(state)
  const muted = mutedOverride ?? state?.muted ?? false
  const pip = mode === 'pip'
  const controlsVisible = !pip && (controlsShown || !active)

  const activeRef = useRef(active)
  const behaviorRef = useRef(backgroundBehavior)
  const hiddenRef = useRef(false)
  const pausedInBackground = useRef(false)

  const send = useCallback((command: PlayerCommandId, params: unknown = null) => {
    webRef.current?.injectJavaScript(playerCommandScript(command, params))
  }, [])

  const pauseIfHidden = useCallback(() => {
    if (!hiddenRef.current || !activeRef.current || behaviorRef.current === 'audio') return
    pausedInBackground.current = true
    send(PlayerCommand.Pause)
  }, [send])

  useEffect(() => {
    activeRef.current = active
    behaviorRef.current = backgroundBehavior
    pauseIfHidden()
  }, [active, backgroundBehavior, pauseIfHidden])

  useEffect(() => {
    configurePictureInPicture(true, backgroundBehavior === 'pip' && active)
  }, [active, backgroundBehavior])
  useEffect(() => () => configurePictureInPicture(false, false), [])

  useEffect(() => onPictureInPictureDismissed(onClose), [onClose])

  useEffect(
    () =>
      onWindowVisibilityChange((visible) => {
        hiddenRef.current = !visible
        if (!visible) {
          pauseIfHidden()
        } else if (pausedInBackground.current) {
          pausedInBackground.current = false
          send(PlayerCommand.Play)
        }
      }),
    [pauseIfHidden, send],
  )

  const waiting = !connected && !failed
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => setFailed(true), STARTUP_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [waiting, webKey])

  useEffect(() => {
    if (!active) return
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {})
    return () => {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {})
    }
  }, [active])

  useEffect(() => {
    if (!controlsShown || !active || qualityOpen) return
    const timer = setTimeout(() => setControlsShown(false), CONTROLS_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [active, controlsShown, interaction, qualityOpen])

  const handleMessage = useCallback(
    (event: WebViewMessageEvent) => {
      const message = parsePlayerMessage(event.nativeEvent.data, token)
      if (!message) return
      setConnected(true)
      if (message.type === 'event') {
        if (message.name === 'error') setFailed((current) => current || !activeRef.current)
        return
      }
      setFailed(false)
      setState(message.state)
      setMutedOverride((current) => (current === message.state.muted ? null : current))
    },
    [token],
  )

  const handleShouldStart = useCallback((request: ShouldStartLoadRequest) => {
    if (request.isTopFrame === false) return true
    const { url } = request
    if (ALLOWED_NAVIGATION.some((prefix) => url.startsWith(prefix))) return true
    if (/^https?:\/\//i.test(url)) void Linking.openURL(url).catch(() => {})
    return false
  }, [])

  const handleOpenWindow = useCallback((event: OpenWindowEvent) => {
    const url = event.nativeEvent.targetUrl
    if (/^https?:\/\//i.test(url)) void Linking.openURL(url).catch(() => {})
  }, [])

  const reload = useCallback(() => {
    setFailed(false)
    setConnected(false)
    setState(null)
    setMutedOverride(null)
    setToken(Crypto.randomUUID())
    setWebKey((key) => key + 1)
  }, [])

  const showControls = () => {
    setControlsShown(true)
    setInteraction((count) => count + 1)
  }
  const hideControls = () => setControlsShown(false)

  const togglePlay = () => {
    showControls()
    send(active ? PlayerCommand.Pause : PlayerCommand.Play)
  }

  const toggleMute = () => {
    showControls()
    const next = !muted
    setMutedOverride(next)
    send(PlayerCommand.SetMuted, next)
  }

  const openPictureInPicture = () => {
    void enterPictureInPicture().then((entered) => {
      if (!entered)
        showSnackbar({ message: "Picture-in-picture isn't available. Check Android's settings." })
    })
  }

  const selectQuality = (quality: PlayerQuality) => {
    setQualityOpen(false)
    send(PlayerCommand.SetQuality, quality.group)
  }

  const subtitle = live ? `${formatViewers(live.viewerCount)} watching` : null
  const fullscreen = mode === 'fullscreen'

  return (
    <View style={[styles.root, style]}>
      <WebView
        key={webKey}
        ref={webRef}
        source={{ html, baseUrl: EMBED_PARENT_URL }}
        style={styles.web}
        containerStyle={styles.web}
        javaScriptEnabled
        domStorageEnabled
        mediaPlaybackRequiresUserAction={false}
        allowsInlineMediaPlayback
        allowsFullscreenVideo={false}
        scrollEnabled={false}
        overScrollMode="never"
        bounces={false}
        textZoom={100}
        setBuiltInZoomControls={false}
        webviewDebuggingEnabled={__DEV__}
        onMessage={handleMessage}
        onShouldStartLoadWithRequest={handleShouldStart}
        onOpenWindow={handleOpenWindow}
        onError={() => setFailed(true)}
        onRenderProcessGone={reload}
        onContentProcessDidTerminate={reload}
      />

      {!pip && !failed && (state === null || state.playback === 'Buffering') ? (
        <View style={styles.center} pointerEvents="none">
          <ActivityIndicator color={CONTROL_COLOR} />
        </View>
      ) : null}

      {!pip && failed ? (
        <View style={[styles.center, styles.failed]}>
          <Text style={styles.failedText}>{"Couldn't load the stream."}</Text>
          <Pressable
            onPress={reload}
            accessibilityRole="button"
            style={({ pressed }) => [styles.retry, pressed && styles.pressed]}
          >
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      ) : null}

      {!pip && active && !controlsVisible ? (
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={showControls}
          accessibilityRole="button"
          accessibilityLabel="Show player controls"
        />
      ) : null}

      {controlsVisible ? (
        <Animated.View
          entering={FADE_IN}
          exiting={FADE_OUT}
          style={StyleSheet.absoluteFill}
          pointerEvents="box-none"
        >
          {active ? (
            <Pressable
              style={[StyleSheet.absoluteFill, styles.scrim]}
              onPress={hideControls}
              accessibilityRole="button"
              accessibilityLabel="Hide player controls"
            />
          ) : null}

          <View
            style={[
              styles.bar,
              styles.topBar,
              {
                paddingLeft: edgeInsets.left + Spacing.one,
                paddingRight: edgeInsets.right + Spacing.one,
              },
            ]}
            pointerEvents="box-none"
          >
            <Pressable
              disabled={!canOpenChat}
              onPress={onOpenChat}
              accessibilityRole="button"
              accessibilityLabel={canOpenChat ? `Open ${title}'s chat` : title}
              style={({ pressed }) => [styles.titleButton, pressed && styles.pressed]}
            >
              <Text style={styles.title} numberOfLines={1}>
                {title}
              </Text>
              {subtitle ? (
                <Text style={styles.subtitle} numberOfLines={1}>
                  {subtitle}
                </Text>
              ) : null}
            </Pressable>
            <PlayerButton icon="close" label="Close stream" onPress={onClose} />
          </View>

          <View
            style={[
              styles.bar,
              styles.bottomBar,
              {
                paddingLeft: edgeInsets.left + Spacing.one,
                paddingRight: edgeInsets.right + Spacing.one,
              },
            ]}
            pointerEvents="box-none"
          >
            <PlayerButton
              icon={active ? 'pauseBars' : 'playArrow'}
              label={active ? 'Pause' : 'Play'}
              onPress={togglePlay}
            />
            <PlayerButton
              icon={muted ? 'volumeOff' : 'volumeOn'}
              label={muted ? 'Unmute' : 'Mute'}
              onPress={toggleMute}
            />
            <View style={styles.spacer} pointerEvents="none" />
            {state && state.qualities.length > 0 ? (
              <PlayerButton
                icon="quality"
                label="Stream quality"
                onPress={() => setQualityOpen(true)}
              />
            ) : null}
            {fullscreen && chatAvailable ? (
              <PlayerButton
                icon={chatVisible ? 'chatOff' : 'chat'}
                label={chatVisible ? 'Hide chat' : 'Show chat'}
                onPress={() => {
                  showControls()
                  onToggleChat()
                }}
              />
            ) : null}
            {pipSupported ? (
              <PlayerButton icon="pip" label="Picture-in-picture" onPress={openPictureInPicture} />
            ) : null}
            <PlayerButton
              icon={fullscreen ? 'fullscreenExit' : 'fullscreen'}
              label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              onPress={() => {
                showControls()
                onToggleFullscreen()
              }}
            />
          </View>
        </Animated.View>
      ) : null}

      <QualitySheet
        visible={qualityOpen && !pip}
        qualities={state?.qualities ?? []}
        current={state?.quality ?? ''}
        onSelect={selectQuality}
        onClose={() => setQualityOpen(false)}
      />
    </View>
  )
}

function PlayerButton({
  icon,
  label,
  onPress,
}: {
  icon: IconName
  label: string
  onPress: () => void
}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <Icon name={icon} size={24} color={CONTROL_COLOR} />
    </Pressable>
  )
}

function QualitySheet({
  visible,
  qualities,
  current,
  onSelect,
  onClose,
}: {
  visible: boolean
  qualities: PlayerQuality[]
  current: string
  onSelect: (quality: PlayerQuality) => void
  onClose: () => void
}) {
  const colors = useTheme()
  return (
    <Sheet visible={visible} onClose={onClose}>
      <View style={styles.sheetHeader}>
        <Text style={[styles.sheetTitle, { color: colors.text }]}>Stream quality</Text>
      </View>
      <View style={styles.sheetList}>
        {qualities.map((quality) => {
          const selected = quality.group === current || (!current && quality.group === AUTO_QUALITY)
          return (
            <Pressable
              key={quality.group}
              onPress={() => onSelect(quality)}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              android_ripple={{ color: colors.backgroundSelected }}
              style={({ pressed }) => [
                styles.sheetRow,
                pressed && { backgroundColor: colors.backgroundElement },
              ]}
            >
              <Text style={[styles.sheetLabel, { color: colors.text }]}>
                {qualityLabel(quality)}
              </Text>
              {selected ? <Icon name="check" size={20} color={colors.primary} /> : null}
            </Pressable>
          )
        })}
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  root: {
    backgroundColor: '#000000',
    overflow: 'hidden',
  },
  web: {
    flex: 1,
    backgroundColor: '#000000',
  },
  center: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  failed: {
    gap: Spacing.two,
    backgroundColor: '#000000',
  },
  failedText: {
    color: CONTROL_COLOR,
    fontSize: 14,
    fontFamily: Fonts.medium,
  },
  retry: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Radius.md,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  retryText: {
    color: CONTROL_COLOR,
    fontSize: 14,
    fontFamily: Fonts.semiBold,
  },
  scrim: {
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
  },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
  },
  topBar: {
    top: 0,
    paddingTop: Spacing.one,
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
  },
  bottomBar: {
    bottom: 0,
    paddingBottom: Spacing.one,
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
  },
  titleButton: {
    flex: 1,
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: Spacing.two,
  },
  title: {
    color: CONTROL_COLOR,
    fontSize: 14,
    fontFamily: Fonts.semiBold,
  },
  subtitle: {
    color: 'rgba(255, 255, 255, 0.75)',
    fontSize: 12,
    fontFamily: Fonts.regular,
  },
  spacer: {
    flex: 1,
  },
  button: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: PressedOpacity.icon,
  },
  sheetHeader: {
    paddingHorizontal: Spacing.four - 4,
    paddingBottom: Spacing.two,
  },
  sheetTitle: {
    fontSize: 17,
    fontFamily: Fonts.bold,
  },
  sheetList: {
    paddingHorizontal: Spacing.two,
    paddingBottom: Spacing.two,
  },
  sheetRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  sheetLabel: {
    fontSize: 15,
    fontFamily: Fonts.medium,
  },
})
