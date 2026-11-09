import { Image } from 'expo-image'
import { useEffect, useState } from 'react'
import { Linking, StyleSheet, Text, View } from 'react-native'
import Animated, { FadeIn, FadeOut, useAnimatedReaction } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import { CARD_PADDING, CardButton, InfoTile } from '@/components/cards/card-parts'
import { Sheet, useSheetExpansion } from '@/components/ui/sheet'
import { Fonts, Radius, Spacing } from '@/constants/theme'
import { useSheetWidth } from '@/hooks/use-adaptive-layout'
import { useTheme } from '@/hooks/use-theme'
import { twitchChannelUrl } from '@/lib/chat/moderation'
import {
  EMOTE_PROVIDERS,
  emotePageUrl,
  largeEmoteUrl,
  loadEmoteDetails,
  type EmoteDetails,
  type EmotePerson,
} from '@/lib/emotes/emote-details'
import { getEmoteAspect, type EmoteEntry } from '@/lib/emotes/emotes'

type Props = {
  emote: EmoteEntry | null
  onClose: () => void
}

const PREVIEW_HEIGHT = 128
const MAX_ASPECT = 3

type DetailsState =
  { key: string; status: 'ready'; details: EmoteDetails } | { key: string; status: 'error' }

function emoteKey(emote: EmoteEntry) {
  return `${emote.provider}:${emote.id}`
}

export function EmoteCardSheet({ emote, onClose }: Props) {
  const colors = useTheme()
  const sheetWidth = useSheetWidth()
  const [shown, setShown] = useState(emote)
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<DetailsState | null>(null)
  const [largeFailed, setLargeFailed] = useState<string | null>(null)

  if (emote && emote !== shown) setShown(emote)

  const key = shown ? emoteKey(shown) : null

  useEffect(() => {
    if (!shown) return
    let cancelled = false
    const current = emoteKey(shown)
    loadEmoteDetails(shown).then(
      (details) => {
        if (!cancelled) setResult({ key: current, status: 'ready', details })
      },
      () => {
        if (!cancelled) setResult({ key: current, status: 'error' })
      },
    )
    return () => {
      cancelled = true
    }
    // Details are per emote, not per row object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt])

  if (!shown) return null

  const provider = EMOTE_PROVIDERS[shown.provider]
  const state = result?.key === key ? result : null
  const details = state?.status === 'ready' ? state.details : null
  const isAlias = details !== null && details.name.toLowerCase() !== shown.code.toLowerCase()
  const pageUrl = emotePageUrl(shown)
  const previewUrl = largeFailed === shown.url ? shown.url : largeEmoteUrl(shown)
  const aspect = Math.min(getEmoteAspect(shown.url, shown.aspect), MAX_ASPECT)
  const previewWidth = Math.min(
    PREVIEW_HEIGHT * aspect,
    sheetWidth - CARD_PADDING * 2 - Spacing.four * 2,
  )
  const previewHeight = previewWidth / aspect

  const open = (url: string) => {
    onClose()
    void Linking.openURL(url).catch(() => {})
  }
  const personTile = (label: string, value: EmotePerson) => (
    <InfoTile
      key={label}
      label={label}
      value={value.name}
      onPress={value.login ? () => open(twitchChannelUrl(value.login!)) : undefined}
      style={styles.tile}
    />
  )

  const tiles = details
    ? [
        isAlias ? (
          <InfoTile key="alias" label="Alias of" value={details.name} style={styles.tile} />
        ) : null,
        details.owner ? personTile('Channel', details.owner) : null,
        details.kind ? (
          <InfoTile key="kind" label="Type" value={details.kind} style={styles.tile} />
        ) : null,
        details.artist ? personTile('Artist', details.artist) : null,
        details.uploader ? personTile('Uploader', details.uploader) : null,
      ].filter(Boolean)
    : []

  return (
    <Sheet
      visible={emote !== null}
      onClose={onClose}
      maxHeight="85%"
      expandable
      footer={
        pageUrl ? (
          <CardButton
            label={`View emote on ${provider.label}`}
            icon="open"
            onPress={() => open(pageUrl)}
          />
        ) : null
      }
    >
      <View style={styles.body}>
        <EmoteTitle code={shown.code} provider={provider} />

        <View style={[styles.preview, { backgroundColor: colors.backgroundElement }]}>
          <Image
            source={previewUrl}
            placeholder={shown.url}
            placeholderContentFit="contain"
            style={{ width: previewWidth, height: previewHeight }}
            contentFit="contain"
            cachePolicy="memory-disk"
            transition={0}
            accessibilityLabel={shown.code}
            onError={() => setLargeFailed(shown.url)}
          />
        </View>

        {state === null ? (
          <View style={styles.tiles}>
            <InfoTile
              label={shown.provider === 'twitch' ? 'Channel' : 'Uploader'}
              value={null}
              style={styles.tile}
            />
          </View>
        ) : state.status === 'error' ? (
          <CardButton
            label="Couldn't load details. Tap to retry."
            icon="refresh"
            onPress={() => setAttempt((current) => current + 1)}
          />
        ) : tiles.length > 0 ? (
          <View style={styles.tiles}>{tiles}</View>
        ) : null}
      </View>
    </Sheet>
  )
}

function EmoteTitle({
  code,
  provider,
}: {
  code: string
  provider: (typeof EMOTE_PROVIDERS)[keyof typeof EMOTE_PROVIDERS]
}) {
  const colors = useTheme()
  const progress = useSheetExpansion()
  const [expanded, setExpanded] = useState(false)

  useAnimatedReaction(
    () => progress.get() > 0.5,
    (next, previous) => {
      if (next !== previous) scheduleOnRN(setExpanded, next)
    },
  )

  const icon = (
    <Image
      source={provider.icon}
      style={styles.providerIcon}
      tintColor={colors.textSecondary}
      contentFit="contain"
    />
  )

  if (!expanded) {
    return (
      <View style={styles.title}>
        {icon}
        <Text style={[styles.code, { color: colors.text }]} numberOfLines={1} ellipsizeMode="tail">
          {code}
        </Text>
      </View>
    )
  }

  return (
    <Animated.View
      entering={FadeIn.duration(160)}
      exiting={FadeOut.duration(120)}
      style={styles.expandedTitle}
    >
      <View style={styles.platform}>
        {icon}
        <Text style={[styles.platformLabel, { color: colors.textSecondary }]}>
          {provider.label} emote
        </Text>
      </View>
      <Text style={[styles.code, styles.fullCode, { color: colors.text }]} selectable>
        {code}
      </Text>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  body: {
    flexGrow: 1,
    paddingHorizontal: CARD_PADDING,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.two,
    gap: Spacing.three - 4,
  },
  title: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two + 2,
    paddingHorizontal: Spacing.four,
    marginBottom: Spacing.one,
  },
  expandedTitle: {
    alignItems: 'center',
    gap: Spacing.one,
    paddingHorizontal: Spacing.two,
    marginBottom: Spacing.one,
  },
  platform: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  platformLabel: {
    fontSize: 14,
    fontFamily: Fonts.medium,
  },
  fullCode: {
    textAlign: 'center',
  },
  providerIcon: {
    width: 26,
    height: 26,
  },
  code: {
    flexShrink: 1,
    fontSize: 22,
    fontFamily: Fonts.bold,
  },
  preview: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.lg,
    paddingVertical: Spacing.four,
    paddingHorizontal: Spacing.four,
    minHeight: PREVIEW_HEIGHT + Spacing.four * 2,
  },
  tiles: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.three - 4,
  },
  tile: {
    flexGrow: 1,
    flexBasis: '40%',
  },
})
