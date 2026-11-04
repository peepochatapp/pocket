import * as WebBrowser from 'expo-web-browser'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'

import { InfoTile } from '@/components/cards/card-parts'
import { ChannelAvatar } from '@/components/chrome/channel-avatar'
import { ChattersSheet } from '@/components/chrome/chatters-sheet'
import { formatViewers } from '@/components/chrome/top-bar'
import { Icon, type IconName } from '@/components/ui/icon'
import { Sheet, SheetScrollable } from '@/components/ui/sheet'
import { Fonts, Radius, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useLiveStream } from '@/hooks/chat/use-chat'
import { useRemoveChannel } from '@/hooks/use-remove-channel'
import { useTheme } from '@/hooks/use-theme'
import { chatStore } from '@/lib/chat/chat-store'
import type { TwitchChannel } from '@/lib/peepochat/config'
import type { TwitchLiveStream } from '@/lib/twitch/twitch-api'

// Same chatlogs instance the Peepochat web client links to.
const CHATLOGS_URL = 'https://logs.rcw.lol'

/** "2h 14m", "45m", or "Just started". */
export function formatUptime(startedAt: string, now: number) {
  const started = Date.parse(startedAt)
  if (!Number.isFinite(started)) return 'Unknown'
  const minutes = Math.floor(Math.max(0, now - started) / 60_000)
  if (minutes < 1) return 'Just started'
  const hours = Math.floor(minutes / 60)
  return hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`
}

/** The time now, updated every 30s so uptime keeps counting. */
function useNow() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

type Props = {
  /** The channel to manage; null hides the sheet. */
  channel: TwitchChannel | null
  onClose: () => void
  /** Opens search scoped to this channel. */
  onSearch: (login: string) => void
}

/** Actions for a single channel: chatters, search, emotes, links and removal. */
export function ChannelSheet({ channel, onClose, onSearch }: Props) {
  const colors = useTheme()
  const { config } = usePeepochat()
  const removeChannel = useRemoveChannel()
  const [shown, setShown] = useState(channel)
  const liveStream = useLiveStream(shown?.login)
  const live = config.highlights.liveIndicatorsEnabled ? liveStream : null
  const [chattersLogin, setChattersLogin] = useState<string | null>(null)
  // Some follow-ups open another modal, which iOS can't present while this one animates out.
  const afterDismiss = useRef<(() => void) | null>(null)

  // Keep the last channel on screen while the sheet animates out.
  if (channel && channel !== shown) setShown(channel)

  const handleDismissed = useCallback(() => {
    const next = afterDismiss.current
    afterDismiss.current = null
    next?.()
  }, [])

  if (!shown) return null
  const { login } = shown
  const name = shown.displayName || login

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

  const openTwitch = () => {
    onClose()
    // A plain link so the Twitch app can pick it up when it's installed.
    void Linking.openURL(`https://www.twitch.tv/${login}`).catch(() => {})
  }

  const openChatlogs = () => {
    onClose()
    void WebBrowser.openBrowserAsync(`${CHATLOGS_URL}/?channel=${encodeURIComponent(login)}`).catch(
      () => {}
    )
  }

  const confirmRemove = () =>
    closeThen(() => {
      Alert.alert(`Remove ${name}?`, 'You can add the channel again at any time.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => removeChannel(login) },
      ])
    })

  return (
    <>
      <Sheet
        visible={channel !== null}
        onClose={onClose}
        onDismissed={handleDismissed}
        maxHeight="90%"
        footer={
          <View style={styles.actions}>
            <View style={styles.tiles}>
              <Tile icon="users" label="Chatters" onPress={openChatters} />
              <Tile icon="search" label="Search" onPress={openSearch} />
              <Tile icon="refresh" label="Reload" accessibilityLabel="Reload emotes" onPress={reloadEmotes} />
            </View>
            <Row icon="open" label="Open channel in Twitch" onPress={openTwitch} />
            <Row icon="open" label="Open chatlogs for this channel" onPress={openChatlogs} />
            <View style={styles.dangerGap} />
            <Row icon="delete" label="Remove channel" destructive onPress={confirmRemove} />
          </View>
        }>
        <SheetScrollable>
          <ScrollView style={styles.scroll} bounces={false}>
            <View style={[styles.header, !live && styles.headerAlone]}>
              <View>
                <ChannelAvatar login={login} uri={shown.profileImageUrl} size={60} live={live !== null} reserveRing />
                {live ? (
                  <View style={[styles.liveBadge, { backgroundColor: colors.live, borderColor: colors.background }]}>
                    <Text style={styles.liveBadgeText}>LIVE</Text>
                  </View>
                ) : null}
              </View>
              <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>
                {name}
              </Text>
            </View>

            {live ? (
              <View style={styles.body}>
                <StreamInfo stream={live} />
              </View>
            ) : null}
          </ScrollView>
        </SheetScrollable>
      </Sheet>

      <ChattersSheet login={chattersLogin} onClose={() => setChattersLogin(null)} />
    </>
  )
}

/** Title, category, viewers and uptime. */
function StreamInfo({ stream }: { stream: TwitchLiveStream }) {
  const now = useNow()
  const viewers = `${formatViewers(stream.viewerCount)} ${stream.viewerCount === 1 ? 'viewer' : 'viewers'}`
  return (
    <View style={styles.info}>
      <InfoTile label={stream.gameName || 'Stream title'} value={stream.title.trim() || 'Untitled stream'} />
      <View style={styles.tiles}>
        <InfoTile label="Viewers" value={viewers} style={styles.half} />
        <InfoTile label="Uptime" value={formatUptime(stream.startedAt, now)} style={styles.half} />
      </View>
    </View>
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
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      android_ripple={{ color: colors.backgroundSelected }}
      style={({ pressed }) => [
        styles.tile,
        { backgroundColor: pressed ? colors.backgroundSelected : colors.backgroundElement },
      ]}>
      <Icon name={icon} size={26} color={colors.text} />
      <Text style={[styles.tileLabel, { color: colors.text }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  )
}

function Row({
  icon,
  label,
  destructive = false,
  onPress,
}: {
  icon: IconName
  label: string
  destructive?: boolean
  onPress: () => void
}) {
  const colors = useTheme()
  const color = destructive ? colors.destructive : colors.text
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      android_ripple={{ color: colors.backgroundSelected }}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: pressed ? colors.backgroundSelected : colors.backgroundElement },
      ]}>
      <Icon name={icon} size={22} color={color} />
      <Text style={[styles.rowLabel, { color }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  header: {
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.three,
  },
  // The tray right below already brings its own spacing.
  headerAlone: {
    paddingBottom: 0,
  },
  name: {
    fontSize: 16,
    fontFamily: Fonts.bold,
  },
  liveBadge: {
    position: 'absolute',
    bottom: -6,
    alignSelf: 'center',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 5,
    borderWidth: 2,
  },
  liveBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    lineHeight: 13,
    letterSpacing: 0.4,
    fontFamily: Fonts.bold,
  },
  info: {
    gap: Spacing.three - 6,
  },
  half: {
    flex: 1,
  },
  scroll: {
    flexShrink: 1,
  },
  body: {
    paddingHorizontal: Spacing.three,
  },
  // The tray already pads its sides; this keeps the old, tighter spacing.
  actions: {
    gap: Spacing.three - 6,
    marginHorizontal: Spacing.three - (Spacing.four - 4),
  },
  tiles: {
    flexDirection: 'row',
    gap: Spacing.three - 6,
  },
  tile: {
    flex: 1,
    height: 86,
    borderRadius: Radius.md,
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
  row: {
    height: 48,
    borderRadius: Radius.md,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three - 4,
    paddingHorizontal: Spacing.three,
  },
  rowLabel: {
    flexShrink: 1,
    fontSize: 15,
    fontFamily: Fonts.medium,
  },
  dangerGap: {
    height: Spacing.two,
  },
})
