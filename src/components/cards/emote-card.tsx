import { Image } from 'expo-image'
import { useEffect, useState, type ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import Animated, { FadeIn, FadeOut, useAnimatedReaction } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import { BackButton, CARD_PADDING, CardButton, InfoTile } from '@/components/cards/card-parts'
import { LargeEmoteImage } from '@/components/cards/large-emote-image'
import { useSheetExpansion, useSheetResize } from '@/components/ui/sheet'
import { Fonts, Radius, Spacing } from '@/constants/theme'
import { useSheetWidth } from '@/hooks/use-adaptive-layout'
import { useTheme } from '@/hooks/use-theme'
import { twitchChannelUrl } from '@/lib/chat/moderation'
import {
  EMOTE_PROVIDERS,
  emoteKey,
  emotePageUrl,
  loadEmoteDetails,
  type EmoteDetails,
  type EmotePerson,
} from '@/lib/emotes/emote-details'
import { getEmoteAspect, type EmoteEntry } from '@/lib/emotes/emotes'

const PREVIEW_HEIGHT = 128
const MAX_ASPECT = 3

type DetailsState =
  { key: string; status: 'ready'; details: EmoteDetails } | { key: string; status: 'error' }

export function emoteCardFooter(emote: EmoteEntry, onOpenUrl: (url: string) => void) {
  const pageUrl = emotePageUrl(emote)
  if (!pageUrl) return null
  return (
    <CardButton
      label={`View emote on ${EMOTE_PROVIDERS[emote.provider].label}`}
      icon="open"
      onPress={() => onOpenUrl(pageUrl)}
    />
  )
}

export function EmoteCard({
  emote,
  onOpenUrl,
  onBack,
  children,
}: {
  emote: EmoteEntry
  onOpenUrl: (url: string) => void
  onBack?: () => void
  children?: ReactNode
}) {
  const colors = useTheme()
  const sheetWidth = useSheetWidth()
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<DetailsState | null>(null)

  const key = emoteKey(emote)

  useEffect(() => {
    let cancelled = false
    loadEmoteDetails(emote).then(
      (details) => {
        if (!cancelled) setResult({ key, status: 'ready', details })
      },
      () => {
        if (!cancelled) setResult({ key, status: 'error' })
      },
    )
    return () => {
      cancelled = true
    }
    // Details are per emote, not per row object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt])

  const provider = EMOTE_PROVIDERS[emote.provider]
  const state = result?.key === key ? result : null
  const details = state?.status === 'ready' ? state.details : null
  const isAlias = details !== null && details.name.toLowerCase() !== emote.code.toLowerCase()
  const aspect = Math.min(getEmoteAspect(emote.url, emote.aspect), MAX_ASPECT)
  const previewWidth = Math.min(
    PREVIEW_HEIGHT * aspect,
    sheetWidth - CARD_PADDING * 2 - Spacing.four * 2,
  )
  const previewHeight = previewWidth / aspect

  const personTile = (label: string, value: EmotePerson) => (
    <InfoTile
      key={label}
      label={label}
      value={value.name}
      onPress={value.login ? () => onOpenUrl(twitchChannelUrl(value.login!)) : undefined}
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
    <View style={styles.body}>
      <View>
        <EmoteTitle code={emote.code} provider={provider} inset={onBack !== undefined} />
        {onBack ? <TitleBack onBack={onBack} /> : null}
      </View>

      <View style={[styles.preview, { backgroundColor: colors.backgroundElement }]}>
        <LargeEmoteImage
          emote={emote}
          style={{ width: previewWidth, height: previewHeight }}
          accessibilityLabel={emote.code}
        />
      </View>

      {children}

      {state === null ? (
        <View style={styles.tiles}>
          <InfoTile
            label={emote.provider === 'twitch' ? 'Channel' : 'Uploader'}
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
  )
}

function TitleBack({ onBack }: { onBack: () => void }) {
  const resize = useSheetResize()
  return (
    <View style={styles.back}>
      <BackButton onPress={() => resize(onBack)} />
    </View>
  )
}

function EmoteTitle({
  code,
  provider,
  inset,
}: {
  code: string
  inset: boolean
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
      <View style={[styles.title, inset && styles.insetTitle]}>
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
      style={[styles.expandedTitle, inset && styles.insetTitle]}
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
  insetTitle: {
    paddingHorizontal: 40,
  },
  back: {
    position: 'absolute',
    top: -6,
    left: -Spacing.two,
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
