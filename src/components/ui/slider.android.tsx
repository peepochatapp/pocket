import { Slider as ComposeSlider } from '@expo/ui/jetpack-compose'
import { fillMaxWidth } from '@expo/ui/jetpack-compose/modifiers'
import { useMemo, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { MaterialHost } from '@/components/ui/material-host'
import { MAX_MARKED_STOPS, snap, type SliderProps } from '@/components/ui/slider-shared'
import { useTheme } from '@/hooks/use-theme'
import { stepHaptic } from '@/lib/ui/haptics'

export type { SliderProps }

const MODIFIERS = [fillMaxWidth()]
const TRANSPARENT = '#00000000'

export function Slider({
  value,
  min,
  max,
  step = 1,
  disabled = false,
  accessibilityLabel,
  onChange,
  onCommit,
}: SliderProps) {
  const colors = useTheme()
  const [draft, setDraft] = useState<number | null>(null)
  const [committed, setCommitted] = useState(value)
  const latest = useRef<number | null>(null)

  if (value !== committed) {
    setCommitted(value)
    setDraft(null)
  }

  const shown = draft ?? value
  const stops = Math.round((max - min) / step)
  const marked = stops <= MAX_MARKED_STOPS

  const sliderColors = useMemo(
    () => ({
      thumbColor: colors.primary,
      activeTrackColor: colors.primary,
      inactiveTrackColor: colors.secondaryContainer,
      activeTickColor: marked ? colors.primaryForeground : TRANSPARENT,
      inactiveTickColor: marked ? colors.onSecondaryContainer : TRANSPARENT,
      disabledThumbColor: colors.primary,
      disabledActiveTrackColor: colors.primary,
      disabledInactiveTrackColor: colors.secondaryContainer,
      disabledActiveTickColor: marked ? colors.primaryForeground : TRANSPARENT,
      disabledInactiveTickColor: marked ? colors.onSecondaryContainer : TRANSPARENT,
    }),
    [colors, marked],
  )

  const handleChange = (raw: number) => {
    const next = snap(raw, min, max, step)
    latest.current = next
    if (next === shown) return
    stepHaptic(!marked)
    setDraft(next)
    onChange?.(next)
  }

  const nudge = (direction: 1 | -1) => {
    const next = snap(value + direction * step, min, max, step)
    if (next !== value) onCommit(next)
  }

  return (
    <View
      style={[styles.root, disabled && styles.disabled]}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      accessibilityValue={{ min, max, now: shown }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => {
        if (!disabled) nudge(event.nativeEvent.actionName === 'increment' ? 1 : -1)
      }}
    >
      <View importantForAccessibility="no-hide-descendants">
        <MaterialHost matchContents={{ vertical: true }}>
          <ComposeSlider
            value={shown}
            min={min}
            max={max}
            steps={Math.max(0, stops - 1)}
            enabled={!disabled}
            colors={sliderColors}
            modifiers={MODIFIERS}
            onValueChange={handleChange}
            onValueChangeFinished={() => {
              const next = latest.current
              latest.current = null
              if (next === null) return
              if (next === value) setDraft(null)
              else onCommit(next)
            }}
          />
        </MaterialHost>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: {
    minHeight: 48,
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.4,
  },
})
