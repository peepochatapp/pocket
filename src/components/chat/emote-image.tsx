import { Image } from 'expo-image'
import { memo, useState } from 'react'
import { Pressable, View } from 'react-native'

import { emoteSource, inlineFit, useChatDisplay } from '@/components/chat/chat-display'
import { getEmoteAspect, rememberEmoteAspect, type EmoteEntry } from '@/lib/emotes/emotes'

const MAX_ASPECT = 4

type Props = {
  emote: EmoteEntry
  overlays?: EmoteEntry[] | null
  size?: number
  onPress?: () => void
  onLongPress?: () => void
}

export const EmoteImage = memo(function EmoteImage({
  emote,
  overlays,
  size: sizeOverride,
  onPress,
  onLongPress,
}: Props) {
  const display = useChatDisplay()
  const size = sizeOverride ?? display.emoteSize
  const [measured, setMeasured] = useState(() => ({
    url: emote.url,
    aspect: getEmoteAspect(emote.url, emote.aspect),
  }))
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
  return (
    <Pressable
      style={{ width, height: slot }}
      hitSlop={{ top: Math.max(0, -top), bottom: Math.max(0, top + size - slot) }}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityLabel={emote.code}
    >
      {images}
    </Pressable>
  )
})
