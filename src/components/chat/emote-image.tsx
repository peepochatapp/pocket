import { Image } from 'expo-image'
import { memo, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { useChatDisplay } from '@/components/chat/chat-display'
import { getEmoteAspect, rememberEmoteAspect, type EmoteEntry } from '@/lib/emotes/emotes'

const MAX_ASPECT = 4

type Props = {
  emote: EmoteEntry
  overlays?: EmoteEntry[] | null
  /** Defaults to the chat's emote size setting. */
  size?: number
}

// Inline emotes sit on the text baseline; this nudge centers a 28px emote on
// the line, and scales with the emote.
const NUDGE_RATIO = 5 / 28

/**
 * Inline emote. Width follows the emote's aspect ratio; when the provider
 * didn't report one, it's measured on first load and remembered app-wide.
 */
export const EmoteImage = memo(function EmoteImage({
  emote,
  overlays,
  size: sizeOverride,
}: Props) {
  const display = useChatDisplay()
  const size = sizeOverride ?? display.emoteSize
  const [aspect, setAspect] = useState(() => getEmoteAspect(emote.url, emote.aspect))
  const width = Math.round(size * Math.min(aspect, MAX_ASPECT))

  return (
    <View
      style={{ width, height: size, transform: [{ translateY: Math.round(size * NUDGE_RATIO) }] }}
      accessibilityLabel={emote.code}>
      <Image
        source={emote.url}
        style={{ width, height: size }}
        contentFit="contain"
        cachePolicy="memory-disk"
        transition={0}
        onLoad={
          emote.aspect
            ? undefined
            : (event) => {
                const next = event.source.width / event.source.height
                rememberEmoteAspect(emote.url, next)
                if (Math.abs(next - aspect) > 0.05) setAspect(next)
              }
        }
      />
      {overlays?.map((overlay, index) => (
        <Image
          key={`${overlay.id}-${index}`}
          source={overlay.url}
          style={[StyleSheet.absoluteFill, { width, height: size }]}
          contentFit="contain"
          cachePolicy="memory-disk"
          transition={0}
        />
      ))}
    </View>
  )
})
