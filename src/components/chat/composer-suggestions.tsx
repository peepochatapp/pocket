import { Image } from 'expo-image'
import { memo, useCallback, useEffect, useRef } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'

import { emoteSource, useChatDisplay } from '@/components/chat/chat-display'
import { Fonts, Radius, Spacing, type ThemeColors } from '@/constants/theme'
import { usageLine, type ChatCommand, type CommandCompletion } from '@/lib/chat/commands/definitions'
import type { ChatterSuggestion, EmoteSuggestion } from '@/lib/chat/completion'
import { EMOTE_PROVIDERS } from '@/lib/emotes/emote-details'
import { getEmoteAspect, type EmoteEntry } from '@/lib/emotes/emotes'

const CHIP_EMOTE_SIZE = 24
const LIST_EMOTE_SIZE = 28
const PROVIDER_ICON_SIZE = 16

function emoteWidth(emote: EmoteEntry, size: number) {
  return Math.round(size * Math.min(getEmoteAspect(emote.url, emote.aspect), 3))
}

/** A callback that keeps its identity, so memoized rows skip re-rendering on each keystroke. */
function useStableCallback<T>(callback: (value: T) => void) {
  const ref = useRef(callback)
  useEffect(() => {
    ref.current = callback
  })
  return useCallback((value: T) => ref.current(value), [])
}

/**
 * Slash command picker. While the command name is being typed it lists
 * matches; once arguments start it shows how to use the command.
 */
export function CommandSuggestions({
  completion,
  highlightFirst,
  colors,
  onPick,
}: {
  completion: CommandCompletion
  /** The send key would pick the first command, so mark it. */
  highlightFirst: boolean
  colors: ThemeColors
  onPick: (command: ChatCommand) => void
}) {
  const card = [styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]

  if (completion.kind === 'usage') {
    return (
      <View style={[card, styles.usage]}>
        <Text style={[styles.usageLine, { color: colors.text }]}>{usageLine(completion.command)}</Text>
        {completion.command.usageDetail ? (
          <Text style={[styles.detail, { color: colors.textSecondary }]}>{completion.command.usageDetail}</Text>
        ) : null}
      </View>
    )
  }

  return (
    <View style={card}>
      <ScrollView
        style={styles.list}
        keyboardShouldPersistTaps="always"
        nestedScrollEnabled
        accessibilityRole="list"
        accessibilityLabel="Command suggestions">
        {completion.commands.map((command, index) => (
          <Pressable
            key={command.name}
            onPress={() => onPick(command)}
            accessibilityRole="button"
            accessibilityLabel={`/${command.name}, ${command.description}`}
            android_ripple={{ color: colors.backgroundSelected }}
            style={({ pressed }) => [
              styles.commandRow,
              (pressed || (highlightFirst && index === 0)) && { backgroundColor: colors.backgroundElement },
            ]}>
            <Text style={[styles.commandName, { color: colors.text }]} numberOfLines={1}>
              /{command.name}
              {command.usage ? <Text style={{ color: colors.textSecondary }}> {command.usage}</Text> : null}
            </Text>
            <Text style={[styles.detail, { color: colors.textSecondary }]} numberOfLines={1}>
              {command.description}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  )
}

/** The full `:query` list; the first row is what the send key picks. */
export function EmoteSuggestionList({
  emotes,
  colors,
  onPick,
}: {
  emotes: EmoteSuggestion[]
  colors: ThemeColors
  onPick: (emote: EmoteSuggestion) => void
}) {
  const pick = useStableCallback(onPick)
  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
      <ScrollView
        style={styles.list}
        keyboardShouldPersistTaps="always"
        nestedScrollEnabled
        accessibilityRole="list"
        accessibilityLabel="Emote suggestions">
        {emotes.map((emote, index) => (
          <EmoteSuggestionRow
            key={`${emote.provider}:${emote.id}`}
            emote={emote}
            highlighted={index === 0}
            colors={colors}
            onPick={pick}
          />
        ))}
      </ScrollView>
    </View>
  )
}

const EmoteSuggestionRow = memo(function EmoteSuggestionRow({
  emote,
  highlighted,
  colors,
  onPick,
}: {
  emote: EmoteSuggestion
  highlighted: boolean
  colors: ThemeColors
  onPick: (emote: EmoteSuggestion) => void
}) {
  const display = useChatDisplay()
  return (
    <Pressable
      onPress={() => onPick(emote)}
      accessibilityRole="button"
      accessibilityLabel={`${emote.code}, ${EMOTE_PROVIDERS[emote.provider].label}`}
      android_ripple={{ color: colors.backgroundSelected }}
      style={({ pressed }) => [
        styles.emoteRow,
        (pressed || highlighted) && { backgroundColor: colors.backgroundElement },
      ]}>
      <View style={styles.emoteSlot}>
        <Image
          source={emoteSource(emote, display)}
          style={{ width: emoteWidth(emote, LIST_EMOTE_SIZE), height: LIST_EMOTE_SIZE }}
          contentFit="contain"
          recyclingKey={emote.url}
          autoplay={display.animateEmotes}
        />
      </View>
      <Text style={[styles.emoteCode, { color: colors.text }]} numberOfLines={1}>
        {emote.code}
      </Text>
      <Image source={EMOTE_PROVIDERS[emote.provider].icon} style={styles.providerIcon} contentFit="contain" />
    </Pressable>
  )
})

type ChipItem =
  | { kind: 'emote'; key: string; emote: EmoteSuggestion }
  | { kind: 'chatter'; key: string; chatter: ChatterSuggestion }

/** A sideways row of emote or chatter matches. */
export function SuggestionChips({
  items,
  highlightFirst,
  colors,
  onPick,
}: {
  items: ChipItem[]
  /** The send key would pick the first chip, so mark it. */
  highlightFirst: boolean
  colors: ThemeColors
  onPick: (item: ChipItem) => void
}) {
  const pick = useStableCallback(onPick)
  return (
    <ScrollView
      horizontal
      keyboardShouldPersistTaps="always"
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.chips}
      accessibilityRole="list">
      {items.map((item, index) => (
        <SuggestionChip
          key={item.key}
          item={item}
          highlighted={highlightFirst && index === 0}
          colors={colors}
          onPick={pick}
        />
      ))}
    </ScrollView>
  )
}

export type { ChipItem }

const SuggestionChip = memo(function SuggestionChip({
  item,
  highlighted,
  colors,
  onPick,
}: {
  item: ChipItem
  highlighted: boolean
  colors: ThemeColors
  onPick: (item: ChipItem) => void
}) {
  return (
    <Pressable
      onPress={() => onPick(item)}
      accessibilityRole="button"
      accessibilityLabel={item.kind === 'emote' ? item.emote.code : `@${item.chatter.mention}`}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: highlighted || pressed ? colors.backgroundSelected : colors.backgroundElement,
          borderColor: highlighted ? colors.chatLink : colors.chromeButtonBorder,
        },
      ]}>
      {item.kind === 'emote' ? (
        <EmoteChip emote={item.emote} colors={colors} />
      ) : (
        <ChatterChip chatter={item.chatter} colors={colors} />
      )}
    </Pressable>
  )
})

function EmoteChip({ emote, colors }: { emote: EmoteSuggestion; colors: ThemeColors }) {
  const display = useChatDisplay()
  return (
    <>
      <Image
        source={emoteSource(emote, display)}
        style={{ width: emoteWidth(emote, CHIP_EMOTE_SIZE), height: CHIP_EMOTE_SIZE }}
        contentFit="contain"
        recyclingKey={emote.url}
        autoplay={display.animateEmotes}
      />
      <Text style={[styles.chipText, { color: colors.text }]} numberOfLines={1}>
        {emote.code}
      </Text>
    </>
  )
}

function ChatterChip({ chatter, colors }: { chatter: ChatterSuggestion; colors: ThemeColors }) {
  const name = chatter.nickname ?? chatter.displayName
  const hint = chatter.nickname
    ? chatter.login
    : chatter.displayName.toLowerCase() !== chatter.login
      ? chatter.login
      : null
  return (
    <>
      <Text style={[styles.chipText, { color: colors.text }]} numberOfLines={1}>
        @{name}
      </Text>
      {hint ? <Text style={[styles.chipHint, { color: colors.textSecondary }]}>{hint}</Text> : null}
    </>
  )
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  list: {
    maxHeight: 208,
  },
  commandRow: {
    paddingHorizontal: Spacing.three - 4,
    paddingVertical: 7,
    gap: 1,
  },
  commandName: {
    fontSize: 14,
    fontFamily: Fonts.semiBold,
  },
  emoteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three - 4,
    paddingHorizontal: Spacing.three - 4,
    paddingVertical: 6,
  },
  emoteSlot: {
    width: LIST_EMOTE_SIZE * 2,
    alignItems: 'center',
  },
  emoteCode: {
    flex: 1,
    fontSize: 14,
    fontFamily: Fonts.medium,
  },
  providerIcon: {
    width: PROVIDER_ICON_SIZE,
    height: PROVIDER_ICON_SIZE,
  },
  usage: {
    paddingHorizontal: Spacing.three - 4,
    paddingVertical: Spacing.two,
    gap: 2,
  },
  usageLine: {
    fontSize: 13,
    fontFamily: Fonts.medium,
  },
  detail: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: Fonts.regular,
  },
  chips: {
    gap: Spacing.two - 2,
    paddingHorizontal: Spacing.half,
    // Room for the shadow, which the scroll view would otherwise clip.
    paddingVertical: Spacing.one,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    maxWidth: 240,
    paddingHorizontal: Spacing.two + 2,
    borderRadius: 18,
    borderWidth: 1,
    // They float over chat, so lift them off it.
    boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
  },
  chipText: {
    flexShrink: 1,
    fontSize: 14,
    fontFamily: Fonts.medium,
  },
  chipHint: {
    fontSize: 11,
    fontFamily: Fonts.regular,
  },
})
