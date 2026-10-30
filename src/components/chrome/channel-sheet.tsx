import * as WebBrowser from 'expo-web-browser'
import { useCallback, useRef, useState } from 'react'
import { Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native'

import { ChannelAvatar } from '@/components/chrome/channel-avatar'
import { ChattersSheet } from '@/components/chrome/chatters-sheet'
import { Icon, type IconName } from '@/components/ui/icon'
import { Sheet } from '@/components/ui/sheet'
import { Fonts, Radius, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useTheme } from '@/hooks/use-theme'
import { chatStore } from '@/lib/chat/chat-store'
import type { TwitchChannel } from '@/lib/peepochat/config'

// Same chatlogs instance the Peepochat web client links to.
const CHATLOGS_URL = 'https://logs.rcw.lol'

type Props = {
  /** The channel to manage; null hides the sheet. */
  channel: TwitchChannel | null
  onClose: () => void
}

/** Actions for a single channel: chatters, emotes, links and removal. */
export function ChannelSheet({ channel, onClose }: Props) {
  const colors = useTheme()
  const { removeChannel } = usePeepochat()
  const [shown, setShown] = useState(channel)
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
      <Sheet visible={channel !== null} onClose={onClose} onDismissed={handleDismissed}>
        <View style={styles.header}>
          <ChannelAvatar login={login} uri={shown.profileImageUrl} size={52} />
          <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>
            {name}
          </Text>
        </View>

        <View style={styles.body}>
          <View style={styles.tiles}>
            <Tile icon="users" label="Chatters" onPress={openChatters} />
            <Tile icon="refresh" label="Reload Emotes" onPress={reloadEmotes} />
          </View>
          <Row icon="open" label="Open channel in Twitch" onPress={openTwitch} />
          <Row icon="open" label="Open chatlogs for this channel" onPress={openChatlogs} />
          <View style={styles.dangerGap} />
          <Row icon="delete" label="Remove channel" destructive onPress={confirmRemove} />
        </View>
      </Sheet>

      <ChattersSheet login={chattersLogin} onClose={() => setChattersLogin(null)} />
    </>
  )
}

function Tile({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const colors = useTheme()
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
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
  name: {
    fontSize: 16,
    fontFamily: Fonts.bold,
  },
  body: {
    gap: Spacing.three - 6,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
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
