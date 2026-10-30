import { Image } from 'expo-image'
import { memo, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { ChatMetrics } from '@/constants/theme'
import { getEmoteAspect, rememberEmoteAspect, type EmoteEntry } from '@/lib/emotes/emotes'

const MAX_ASPECT = 4

type Props = {
  emote: EmoteEntry
  overlays?: EmoteEntry[] | null
  size?: number
}

/**
 * Inline emote. Width follows the emote's aspect ratio; when the provider
 * didn't report one, it's measured on first load and remembered app-wide.
 */
export const EmoteImage = memo(function EmoteImage({
  emote,
  overlays,
  size = ChatMetrics.emoteSize,
}: Props) {
  const [aspect, setAspect] = useState(() => getEmoteAspect(emote.url, emote.aspect))
  const width = Math.round(size * Math.min(aspect, MAX_ASPECT))

  return (
    <View style={{ width, height: size }} accessibilityLabel={emote.code}>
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
