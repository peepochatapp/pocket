import { Image } from 'expo-image'
import * as WebBrowser from 'expo-web-browser'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Linking, ScrollView, StyleSheet, Text, View, type ViewInstance } from 'react-native'
import Animated, { Extrapolation, interpolate, useAnimatedStyle } from 'react-native-reanimated'

import { CARD_PADDING, CardButton, CircleButton } from '@/components/cards/card-parts'
import { ChannelAvatar } from '@/components/chrome/channel-avatar'
import { ChattersSheet } from '@/components/chrome/chatters-sheet'
import { formatViewers } from '@/components/chrome/top-bar'
import { Icon, type IconName } from '@/components/ui/icon'
import { MorphPressable } from '@/components/ui/morph-pressable'
import {
  AnchoredPopoverMenu,
  type AnchoredMenuItem,
  type MenuAnchor,
} from '@/components/ui/popover-menu'
import { Sheet, SheetScrollable, useSheetExpansion } from '@/components/ui/sheet'
import { Fonts, Shape, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useLiveChecked, useLiveStream } from '@/hooks/chat/use-chat'
import { useSheetWidth } from '@/hooks/use-adaptive-layout'
import { useRemoveChannel } from '@/hooks/use-remove-channel'
import { useTheme } from '@/hooks/use-theme'
import { chatStore } from '@/lib/chat/chat-store'
import { chatlogsChannelUrl, twitchChannelUrl, twitchReportUrl } from '@/lib/chat/moderation'
import type { TwitchChannel } from '@/lib/peepochat/config'
import { closeStream, useWatchedStream } from '@/lib/player/player-store'
import type { TwitchLiveStream } from '@/lib/twitch/twitch-api'

const AVATAR_SIZE = 56
const TILE_GAP = Spacing.three - 6
const THUMBNAIL_REFRESH_MS = 5 * 60 * 1000

export function formatUptime(startedAt: string, now: number) {
  const started = Date.parse(startedAt)
  if (!Number.isFinite(started)) return 'Unknown'
  const minutes = Math.floor(Math.max(0, now - started) / 60_000)
  if (minutes < 1) return 'Just started'
  const hours = Math.floor(minutes / 60)
  return hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`
}

function useNow() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

function formatViewerCount(count: number) {
  return `${formatViewers(count)} ${count === 1 ? 'viewer' : 'viewers'}`
}

function thumbnailUrl(login: string, now: number) {
  const refresh = Math.floor(now / THUMBNAIL_REFRESH_MS)
  return `https://static-cdn.jtvnw.net/previews-ttv/live_user_${encodeURIComponent(login.toLowerCase())}-640x360.jpg?t=${refresh}`
}

type Props = {
  channel: TwitchChannel | null
  onClose: () => void
  onSearch: (login: string) => void
  onWatch: (login: string) => void
}

export function ChannelSheet({ channel, onClose, onSearch, onWatch }: Props) {
  const { account, config } = usePeepochat()
  const removeChannel = useRemoveChannel()
  const sheetWidth = useSheetWidth()
  const [shown, setShown] = useState(channel)
  const [menuAnchor, setMenuAnchor] = useState<MenuAnchor | null>(null)
  const liveStream = useLiveStream(shown?.login)
  const liveChecked = useLiveChecked(shown?.login)
  const live = config.highlights.liveIndicatorsEnabled ? liveStream : null
  const [chattersLogin, setChattersLogin] = useState<string | null>(null)
  const watchedLogin = useWatchedStream()
  // Some follow-ups open another modal, which iOS can't present while this one animates out.
  const afterDismiss = useRef<(() => void) | null>(null)

  if (channel && channel !== shown) {
    setShown(channel)
    setMenuAnchor(null)
  }

  const handleDismissed = useCallback(() => {
    const next = afterDismiss.current
    afterDismiss.current = null
    next?.()
  }, [])

  if (!shown) return null
  const { login } = shown
  const name = shown.displayName || login
  const isOwnChannel = account?.login.toLowerCase() === login.toLowerCase()
  const thumbnailHeight = Math.round(((sheetWidth - CARD_PADDING * 2) * 9) / 16)

  const closeThen = (action: () => void) => {
    afterDismiss.current = action
    onClose()
  }

  const openChatters = () => closeThen(() => setChattersLogin(login))

  const openSearch = () => closeThen(() => onSearch(login))

  const reloadEmotes = () => {
    onClose()
    void chatStore.reloadEmotes(login)
  }

  const watching = watchedLogin === login
  const toggleWatch = () => {
    onClose()
    if (watching) closeStream()
    else onWatch(login)
  }

  const openUrl = (url: string, inApp = false) => {
    onClose()
    if (inApp) void WebBrowser.openBrowserAsync(url).catch(() => {})
    else void Linking.openURL(url).catch(() => {})
  }

  const confirmRemove = () =>
    closeThen(() => {
      Alert.alert(`Remove ${name}?`, 'You can add the channel again at any time.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => removeChannel(login) },
      ])
    })

  const closeMenu = () => setMenuAnchor(null)
  const item = (
    key: string,
    label: string,
    icon: IconName,
    action: () => void,
    destructive = false,
  ): AnchoredMenuItem => ({
    key,
    label,
    icon,
    destructive,
    onPress: () => {
      closeMenu()
      action()
    },
  })

  const menuGroups: AnchoredMenuItem[][] = [
    [
      item('twitch', 'Open channel on Twitch', 'open', () => openUrl(twitchChannelUrl(login))),
      item('logs', 'View chatlogs', 'logs', () => openUrl(chatlogsChannelUrl(login), true)),
    ],
    isOwnChannel
      ? []
      : [item('report', 'Report channel', 'report', () => openUrl(twitchReportUrl(login)), true)],
  ]

  return (
    <>
      <Sheet
        visible={channel !== null}
        onClose={onClose}
        onDismissed={handleDismissed}
        maxHeight="90%"
        expandable={live !== null}
        expandBy={thumbnailHeight}
        footer={
          <View style={styles.actions}>
            <View style={styles.tiles}>
              <Tile icon="users" label="Chatters" onPress={openChatters} />
              <Tile icon="search" label="Search" onPress={openSearch} />
              <Tile
                icon="refresh"
                label="Reload"
                accessibilityLabel="Reload emotes"
                onPress={reloadEmotes}
              />
            </View>
            <CardButton
              label={watching ? 'Stop watching' : 'Watch stream'}
              icon={watching ? 'close' : 'watch'}
              onPress={toggleWatch}
            />
            <CardButton label="Remove channel" icon="delete" destructive onPress={confirmRemove} />
          </View>
        }
      >
        <SheetScrollable>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.main} bounces={false}>
            <ChannelHeader
              login={login}
              name={name}
              avatarUrl={shown.profileImageUrl}
              live={live}
              showOffline={config.highlights.liveIndicatorsEnabled && liveChecked}
              onMore={setMenuAnchor}
            />
            {live ? (
              <StreamPreview
                login={login}
                stream={live}
                thumbnailHeight={thumbnailHeight}
                onPress={() => openUrl(twitchChannelUrl(login))}
              />
            ) : null}
          </ScrollView>
        </SheetScrollable>

        {/* Rendered inside the sheet so it stacks on top of it (iOS can't show sibling modals). */}
        {menuAnchor ? (
          <AnchoredPopoverMenu anchor={menuAnchor} groups={menuGroups} onClose={closeMenu} />
        ) : null}
      </Sheet>

      <ChattersSheet login={chattersLogin} onClose={() => setChattersLogin(null)} />
    </>
  )
}

function ChannelHeader({
  login,
  name,
  avatarUrl,
  live,
  showOffline,
  onMore,
}: {
  login: string
  name: string
  avatarUrl: string | undefined
  live: TwitchLiveStream | null
  showOffline: boolean
  onMore: (anchor: MenuAnchor) => void
}) {
  const colors = useTheme()
  const moreRef = useRef<ViewInstance>(null)
  return (
    <View style={styles.header}>
      <ChannelAvatar
        login={login}
        uri={avatarUrl}
        size={AVATAR_SIZE}
        live={live !== null}
        reserveRing
      />
      <View style={styles.identity}>
        <View
          style={styles.titleRow}
          accessible
          accessibilityRole="header"
          accessibilityLabel={live ? `${name}, live` : name}
        >
          <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>
            {name}
          </Text>
          {live ? (
            <View style={[styles.livePill, { backgroundColor: colors.live }]}>
              <Text style={styles.livePillText}>LIVE</Text>
            </View>
          ) : null}
        </View>
        {live ? (
          <LiveStats stream={live} />
        ) : showOffline ? (
          <Text style={[styles.stats, { color: colors.textSecondary }]} numberOfLines={1}>
            Offline
          </Text>
        ) : null}
      </View>
      <View ref={moreRef} collapsable={false}>
        <CircleButton
          icon="more"
          label="More options"
          onPress={() =>
            moreRef.current?.measureInWindow((x, y, width, height) =>
              onMore({ x, y, width, height }),
            )
          }
        />
      </View>
    </View>
  )
}

function LiveStats({ stream }: { stream: TwitchLiveStream }) {
  const colors = useTheme()
  const now = useNow()
  return (
    <Text style={[styles.stats, { color: colors.textSecondary }]} numberOfLines={1}>
      {formatViewerCount(stream.viewerCount)} · {formatUptime(stream.startedAt, now)}
    </Text>
  )
}

/**
 * The thumbnail is always laid out at full size and only its window grows
 * with the sheet, so expanding never resizes the image itself.
 */
function StreamPreview({
  login,
  stream,
  thumbnailHeight,
  onPress,
}: {
  login: string
  stream: TwitchLiveStream
  thumbnailHeight: number
  onPress: () => void
}) {
  const colors = useTheme()
  const now = useNow()
  const progress = useSheetExpansion()

  const windowStyle = useAnimatedStyle(() => ({
    height: progress.get() * thumbnailHeight,
  }))

  const imageStyle = useAnimatedStyle(() => {
    const p = progress.get()
    return {
      opacity: interpolate(p, [0, 0.6], [0, 1], Extrapolation.CLAMP),
      transform: [
        { translateY: -((1 - p) * thumbnailHeight) / 2 },
        { scale: interpolate(p, [0, 1], [1.08, 1], Extrapolation.CLAMP) },
      ],
    }
  })

  const title = stream.title.trim() || 'Untitled stream'

  return (
    <MorphPressable
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={
        stream.gameName ? `Watch stream: ${title}, ${stream.gameName}` : `Watch stream: ${title}`
      }
      accessibilityHint="Opens the stream on Twitch"
      radius={Shape.large}
      pressedRadius={Shape.medium}
      style={({ pressed }) => [
        styles.preview,
        { backgroundColor: pressed ? colors.backgroundSelected : colors.backgroundElement },
      ]}
    >
      <Animated.View
        style={[styles.thumbnailWindow, windowStyle]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Animated.View
          style={[
            styles.thumbnail,
            { height: thumbnailHeight, backgroundColor: colors.backgroundSelected },
            imageStyle,
          ]}
        >
          <Image
            source={thumbnailUrl(login, now)}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            cachePolicy="memory"
            transition={200}
          />
        </Animated.View>
      </Animated.View>
      <View style={styles.previewText}>
        <Text style={[styles.previewTitle, { color: colors.text }]} numberOfLines={2}>
          {title}
        </Text>
        {stream.gameName ? (
          <Text style={[styles.previewSummary, { color: colors.textSecondary }]} numberOfLines={1}>
            {stream.gameName}
          </Text>
        ) : null}
      </View>
    </MorphPressable>
  )
}

function Tile({
  icon,
  label,
  accessibilityLabel,
  onPress,
}: {
  icon: IconName
  label: string
  accessibilityLabel?: string
  onPress: () => void
}) {
  const colors = useTheme()
  return (
    <MorphPressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      radius={Shape.large}
      pressedRadius={Shape.small}
      style={({ pressed }) => [
        styles.tile,
        { backgroundColor: pressed ? colors.backgroundSelected : colors.backgroundElement },
      ]}
    >
      <Icon name={icon} size={26} color={colors.text} />
      <Text style={[styles.tileLabel, { color: colors.text }]} numberOfLines={1}>
        {label}
      </Text>
    </MorphPressable>
  )
}

const styles = StyleSheet.create({
  scroll: {
    flexShrink: 1,
    flexGrow: 1,
  },
  main: {
    flexGrow: 1,
    paddingHorizontal: CARD_PADDING,
    gap: Spacing.three - 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three - 4,
  },
  identity: {
    flex: 1,
    gap: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  name: {
    flexShrink: 1,
    fontSize: 20,
    lineHeight: 26,
    fontFamily: Fonts.bold,
  },
  stats: {
    fontSize: 14,
    lineHeight: 19,
    fontFamily: Fonts.medium,
  },
  livePill: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  livePillText: {
    color: '#FFFFFF',
    fontSize: 10,
    lineHeight: 13,
    letterSpacing: 0.4,
    fontFamily: Fonts.bold,
  },
  preview: {
    borderRadius: Shape.large,
    overflow: 'hidden',
  },
  thumbnailWindow: {
    overflow: 'hidden',
  },
  thumbnail: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  previewText: {
    paddingHorizontal: Spacing.three - 2,
    paddingVertical: Spacing.three - 4,
    gap: 2,
  },
  previewTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontFamily: Fonts.medium,
  },
  previewSummary: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: Fonts.regular,
  },
  actions: {
    gap: TILE_GAP,
  },
  tiles: {
    flexDirection: 'row',
    gap: TILE_GAP,
  },
  tile: {
    flex: 1,
    height: 86,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.two,
  },
  tileLabel: {
    fontSize: 15,
    fontFamily: Fonts.medium,
  },
})
