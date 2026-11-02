import { Image } from 'expo-image'
import { memo, useState } from 'react'
import { Pressable, View } from 'react-native'

import { emoteSource, inlineFit, useChatDisplay } from '@/components/chat/chat-display'
import { getEmoteAspect, rememberEmoteAspect, type EmoteEntry } from '@/lib/emotes/emotes'

const MAX_ASPECT = 4

type Props = {
  emote: EmoteEntry
  overlays?: EmoteEntry[] | null
  /** Defaults to the chat's emote size setting. */
  size?: number
  onPress?: () => void
  onLongPress?: () => void
}

/**
 * Inline emote. It takes a short slot on the text line and draws its full
 * height past it, so it doesn't make the line taller. Width follows the
 * emote's aspect ratio; when the provider didn't report one, it's measured on
 * first load and remembered app-wide.
 */
export const EmoteImage = memo(function EmoteImage({
  emote,
  overlays,
  size: sizeOverride,
  onPress,
  onLongPress,
}: Props) {
  const display = useChatDisplay()
  const size = sizeOverride ?? display.emoteSize
  // Keyed by url: the same instance can be handed a different emote.
  const [measured, setMeasured] = useState(() => ({ url: emote.url, aspect: getEmoteAspect(emote.url, emote.aspect) }))
  let aspect = measured.aspect
  if (measured.url !== emote.url) {
    aspect = getEmoteAspect(emote.url, emote.aspect)
    setMeasured({ url: emote.url, aspect })
  }
  const width = Math.round(size * Math.min(aspect, MAX_ASPECT))
  const { slot, top } = inlineFit(size, display.fontSize)
  const frame = { position: 'absolute', left: 0, top, width, height: size } as const

  const images = (
    <>
      <Image
        source={emoteSource(emote, display)}
        // Chat recycles rows; drop the last emote right away instead of showing it until this one loads.
        recyclingKey={emote.url}
        style={frame}
        contentFit="contain"
        cachePolicy="memory-disk"
        transition={0}
        autoplay={display.animateEmotes}
        onLoad={
          emote.aspect
            ? undefined
            : (event) => {
                const next = event.source.width / event.source.height
                rememberEmoteAspect(emote.url, next)
                if (Math.abs(next - aspect) > 0.05) setMeasured({ url: emote.url, aspect: next })
              }
        }
      />
      {overlays?.map((overlay, index) => (
        <Image
          key={`${overlay.id}-${index}`}
          source={emoteSource(overlay, display)}
          style={frame}
          contentFit="contain"
          cachePolicy="memory-disk"
          transition={0}
          autoplay={display.animateEmotes}
        />
      ))}
    </>
  )

  if (!onPress) {
    return (
      <View style={{ width, height: slot }} accessibilityLabel={emote.code}>
        {images}
      </View>
    )
  }
  // The slot is shorter than the emote; stretch the tap area over all of it.
  return (
    <Pressable
      style={{ width, height: slot }}
      hitSlop={{ top: Math.max(0, -top), bottom: Math.max(0, top + size - slot) }}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityLabel={emote.code}>
      {images}
    </Pressable>
  )
})
