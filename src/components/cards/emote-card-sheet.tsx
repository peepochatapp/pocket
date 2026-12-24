import { useMemo, useState } from 'react'
import { Linking } from 'react-native'

import { EmoteCard, emoteCardFooter } from '@/components/cards/emote-card'
import { OverlaysButton, OverlaysSheet, uniqueOverlays } from '@/components/cards/emote-overlays'
import { Sheet } from '@/components/ui/sheet'
import type { EmoteStack } from '@/lib/chat/message-tokens'

type Props = {
  stack: EmoteStack | null
  onClose: () => void
}

export function EmoteCardSheet({ stack, onClose }: Props) {
  const [current, setCurrent] = useState(stack)
  const [shown, setShown] = useState(stack)
  const [overlaysOpen, setOverlaysOpen] = useState(false)

  if (stack !== current) {
    setCurrent(stack)
    setOverlaysOpen(false)
    if (stack) setShown(stack)
  }

  const overlays = useMemo(() => uniqueOverlays(shown?.overlays ?? []), [shown])

  if (!shown) return null

  const openUrl = (url: string) => {
    onClose()
    void Linking.openURL(url).catch(() => {})
  }

  return (
    <Sheet
      visible={stack !== null}
      onClose={onClose}
      maxHeight="85%"
      expandable
      footer={emoteCardFooter(shown.emote, openUrl)}
    >
      <EmoteCard emote={shown.emote} onOpenUrl={openUrl}>
        {overlays.length > 0 ? (
          <OverlaysButton overlays={overlays} onPress={() => setOverlaysOpen(true)} />
        ) : null}
      </EmoteCard>

      {/* Rendered inside this sheet so it stacks on top of it (iOS can't show sibling modals). */}
      <OverlaysSheet
        overlays={overlays}
        visible={overlaysOpen}
        onClose={() => setOverlaysOpen(false)}
        onOpenUrl={openUrl}
      />
    </Sheet>
  )
}
