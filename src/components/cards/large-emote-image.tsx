import { Image, type ImageStyle } from 'expo-image'
import { useState } from 'react'
import type { StyleProp } from 'react-native'

import { largeEmoteUrl } from '@/lib/emotes/emote-details'
import type { EmoteEntry } from '@/lib/emotes/emotes'

export function LargeEmoteImage({
  emote,
  style,
  autoplay,
  accessibilityLabel,
}: {
  emote: EmoteEntry
  style: StyleProp<ImageStyle>
  autoplay?: boolean
  accessibilityLabel?: string
}) {
  const [failed, setFailed] = useState<string | null>(null)
  return (
    <Image
      source={failed === emote.url ? emote.url : largeEmoteUrl(emote)}
      placeholder={emote.url}
      placeholderContentFit="contain"
      style={style}
      contentFit="contain"
      cachePolicy="memory-disk"
      transition={0}
      autoplay={autoplay}
      accessibilityLabel={accessibilityLabel}
      onError={() => setFailed(emote.url)}
    />
  )
}
