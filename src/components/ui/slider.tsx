import { useState } from 'react'
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'

import { useTheme } from '@/hooks/use-theme'

const THUMB = 22
const TRACK = 4

type Props = {
  value: number
  min: number
  max: number
  step?: number
  disabled?: boolean
  accessibilityLabel?: string
  /** Every step while dragging; use it for live labels. */
  onChange?: (value: number) => void
  /** Once, when the finger lifts. May repeat the current value. */
  onCommit: (value: number) => void
}

function snap(value: number, min: number, max: number, step: number) {
  const stepped = Math.round((value - min) / step) * step + min
  return Math.min(max, Math.max(min, stepped))
}

/**
 * Horizontal slider. Holds its own value while dragging and only commits on
 * release, so settings aren't rewritten on every step. Vertical drags fall
 * through to the scroll view around it.
 */
export function Slider({
  value,
  min,
  max,
  step = 1,
  disabled = false,
  accessibilityLabel,
  onChange,
  onCommit,
}: Props) {
  const colors = useTheme()
  const [width, setWidth] = useState(0)
  const [draft, setDraft] = useState<number | null>(null)
  const [committed, setCommitted] = useState(value)
  const usable = Math.max(0, width - THUMB)

  // A new value (from a commit, or a reset elsewhere) replaces the draft.
  // Until then the draft stays on screen so the thumb doesn't flick back.
  if (value !== committed) {
    setCommitted(value)
    setDraft(null)
  }

  const shown = draft ?? value
  const fraction = max > min ? (shown - min) / (max - min) : 0

  const valueAt = (x: number) => snap(min + ((x - THUMB / 2) / Math.max(1, usable)) * (max - min), min, max, step)

  const move = (x: number) => {
    const next = valueAt(x)
    if (next === draft) return
    setDraft(next)
    onChange?.(next)
  }

  const finish = (x: number) => onCommit(valueAt(x))

  const pan = Gesture.Pan()
    .enabled(!disabled)
    .runOnJS(true)
    .activeOffsetX([-6, 6])
    .failOffsetY([-12, 12])
    .onStart((event) => move(event.x))
    .onUpdate((event) => move(event.x))
    .onEnd((event) => finish(event.x))

  const tap = Gesture.Tap()
    .enabled(!disabled)
    .runOnJS(true)
    .onEnd((event) => {
      move(event.x)
      finish(event.x)
    })

  const nudge = (direction: 1 | -1) => {
    const next = snap(value + direction * step, min, max, step)
    if (next !== value) onCommit(next)
  }

  return (
    <GestureDetector gesture={Gesture.Exclusive(pan, tap)}>
      <View
        style={[styles.root, disabled && styles.disabled]}
        onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={accessibilityLabel}
        accessibilityValue={{ min, max, now: shown }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(event) => nudge(event.nativeEvent.actionName === 'increment' ? 1 : -1)}>
        <View style={[styles.track, { backgroundColor: colors.backgroundSelected }]}>
          <View style={[styles.fill, { width: fraction * usable + THUMB / 2, backgroundColor: colors.primary }]} />
        </View>
        <View
          style={[
            styles.thumb,
            { left: fraction * usable, backgroundColor: colors.primaryForeground, borderColor: colors.primary },
          ]}
        />
      </View>
    </GestureDetector>
  )
}

const styles = StyleSheet.create({
  root: {
    height: THUMB + 16,
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.4,
  },
  track: {
    height: TRACK,
    borderRadius: TRACK / 2,
    overflow: 'hidden',
  },
  fill: {
    height: TRACK,
  },
  thumb: {
    position: 'absolute',
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    borderWidth: 6,
  },
})
