import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { StyleSheet } from 'react-native'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'

import { Spacing } from '@/constants/theme'

export type ComposerOverlayRef = RefObject<((node: ReactNode) => void) | null>

export function useComposerOverlayRef(): ComposerOverlayRef {
  return useRef<((node: ReactNode) => void) | null>(null)
}

/**
 * Floats the composer's suggestion chips over the bottom of the chat, so they
 * don't push the chat around while typing. It lives in the pane rather than
 * the composer because Android only delivers taps inside a view's own bounds.
 */
export function ComposerOverlaySlot({ overlayRef }: { overlayRef: ComposerOverlayRef }) {
  const [node, setNode] = useState<ReactNode>(null)

  useLayoutEffect(() => {
    overlayRef.current = setNode
    return () => {
      overlayRef.current = null
    }
  }, [overlayRef])

  if (!node) return null
  return (
    <Animated.View
      entering={FadeIn.duration(120)}
      exiting={FadeOut.duration(100)}
      style={styles.slot}
      pointerEvents="box-none">
      {node}
    </Animated.View>
  )
}

/** Shows `node` in the pane's overlay slot; null hides it. */
export function useComposerOverlay(overlayRef: ComposerOverlayRef | undefined, node: ReactNode) {
  useLayoutEffect(() => {
    overlayRef?.current?.(node)
  })
  useEffect(
    () => () => {
      overlayRef?.current?.(null)
    },
    [overlayRef]
  )
}

const styles = StyleSheet.create({
  slot: {
    position: 'absolute',
    left: Spacing.three - 4,
    right: Spacing.three - 4,
    bottom: Spacing.two,
  },
})
