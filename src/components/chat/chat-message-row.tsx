import { Image } from 'expo-image'
import { useMemo } from 'react'
import { StyleSheet, Text, View } from 'react-native'

import { ChatMetrics, Fonts, Spacing } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'
import type { TwitchChatMessage, TwitchEmote } from '@/lib/twitch/twitch-chat'

type Props = {
  message: TwitchChatMessage
  striped?: boolean
}

function buildBodySegments(text: string, emotes: TwitchEmote[]) {
  if (emotes.length === 0) {
    return [{ type: 'text' as const, value: text }]
  }

  const segments: Array<
    | { type: 'text'; value: string }
    | { type: 'emote'; emote: TwitchEmote }
  > = []
  let cursor = 0

  for (const emote of emotes) {
    if (emote.start > cursor) {
      segments.push({ type: 'text', value: text.slice(cursor, emote.start) })
    }
    segments.push({ type: 'emote', emote })
    cursor = emote.end + 1
  }

  if (cursor < text.length) {
    segments.push({ type: 'text', value: text.slice(cursor) })
  }

  return segments
}

export function ChatMessageRow({ message, striped = false }: Props) {
  const colors = useTheme()
  const segments = useMemo(
    () => buildBodySegments(message.text, message.emotes),
    [message.emotes, message.text]
  )

  const nameColor = message.color || colors.primary
  const isDeleted = Boolean(message.deletedAt)
  const time = new Date(message.receivedAt)
  const timestamp = `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`

  return (
    <View
      style={[
        styles.row,
        striped && { backgroundColor: colors.chatRowAlt },
        isDeleted && styles.deleted,
      ]}>
      <Text style={[styles.timestamp, { color: colors.chatTimestamp }]}>
        {timestamp}
      </Text>
      <Text style={[styles.name, { color: nameColor }]} numberOfLines={1}>
        {message.displayName}
      </Text>
      <Text style={[styles.colon, { color: colors.chatTimestamp }]}>:</Text>
      <View style={styles.body}>
        {segments.map((segment, index) => {
          if (segment.type === 'text') {
            return (
              <Text
                key={`t-${index}`}
                style={[
                  styles.bodyText,
                  { color: colors.text },
                  isDeleted && styles.deletedText,
                  message.flags.isAction && styles.action,
                ]}>
                {segment.value}
              </Text>
            )
          }

          return (
            <Image
              key={`e-${segment.emote.id}-${index}`}
              source={{ uri: segment.emote.imageUrl }}
              style={styles.emote}
              contentFit="contain"
            />
          )
        })}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
    columnGap: 4,
    rowGap: 2,
  },
  timestamp: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  name: {
    fontSize: ChatMetrics.fontSize,
    fontFamily: Fonts.bold,
    maxWidth: 140,
  },
  colon: {
    fontSize: ChatMetrics.fontSize,
  },
  body: {
    flexShrink: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  bodyText: {
    fontSize: ChatMetrics.fontSize,
    lineHeight: ChatMetrics.lineHeight,
  },
  emote: {
    width: ChatMetrics.emoteSize,
    height: ChatMetrics.emoteSize,
    marginHorizontal: 1,
  },
  action: {
    fontStyle: 'italic',
  },
  deleted: {
    opacity: 0.55,
  },
  deletedText: {
    textDecorationLine: 'line-through',
  },
})
