import { Image } from 'expo-image'
import { useEffect, useState } from 'react'
import { Linking, StyleSheet, Text, useWindowDimensions, View } from 'react-native'

import { CARD_PADDING, CardButton, InfoTile } from '@/components/cards/card-parts'
import { Sheet } from '@/components/ui/sheet'
import { Fonts, Radius, Spacing } from '@/constants/theme'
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
  /** The emote to show; null hides the card. */
  emote: EmoteEntry | null
  onClose: () => void
}

const PREVIEW_HEIGHT = 128
const MAX_ASPECT = 3

type DetailsState =
  | { key: string; status: 'ready'; details: EmoteDetails }
  | { key: string; status: 'error' }

function emoteKey(emote: EmoteEntry) {
  return `${emote.provider}:${emote.id}`
}

/** Big preview plus who made or uploaded an emote. */
export function EmoteCardSheet({ emote, onClose }: Props) {
  const colors = useTheme()
  const { width: screenWidth } = useWindowDimensions()
  const [shown, setShown] = useState(emote)
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<DetailsState | null>(null)
  const [largeFailed, setLargeFailed] = useState<string | null>(null)

  // Keep the last emote on screen while the sheet animates out.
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
      }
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
  const previewWidth = Math.min(PREVIEW_HEIGHT * aspect, screenWidth - CARD_PADDING * 2 - Spacing.four * 2)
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
        isAlias ? <InfoTile key="alias" label="Alias of" value={details.name} style={styles.tile} /> : null,
        details.owner ? personTile('Channel', details.owner) : null,
        details.kind ? <InfoTile key="kind" label="Type" value={details.kind} style={styles.tile} /> : null,
        details.artist ? personTile('Artist', details.artist) : null,
        details.uploader ? personTile('Uploader', details.uploader) : null,
      ].filter(Boolean)
    : []

  return (
    <Sheet
      visible={emote !== null}
      onClose={onClose}
      maxHeight="85%"
      footer={
        pageUrl ? (
          <CardButton label={`View emote on ${provider.label}`} icon="open" onPress={() => open(pageUrl)} />
        ) : null
      }>
      <View style={styles.body}>
        <View style={styles.title}>
          <Image source={provider.icon} style={styles.providerIcon} tintColor={colors.textSecondary} contentFit="contain" />
          <Text style={[styles.code, { color: colors.text }]} numberOfLines={1} selectable>
            {shown.code}
          </Text>
        </View>

        <View style={[styles.preview, { backgroundColor: colors.backgroundElement }]}>
          <Image
            source={previewUrl}
            placeholder={shown.url}
            // Stretch the small chat emote to full size while the large one loads.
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
            <InfoTile label={shown.provider === 'twitch' ? 'Channel' : 'Uploader'} value={null} style={styles.tile} />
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

const styles = StyleSheet.create({
  body: {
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
  // Two per row; a lone tile stretches to full width.
  tile: {
    flexGrow: 1,
    flexBasis: '40%',
  },
})
