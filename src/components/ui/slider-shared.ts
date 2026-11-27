export const MAX_MARKED_STOPS = 20

export type SliderProps = {
  value: number
  min: number
  max: number
  step?: number
  disabled?: boolean
  accessibilityLabel?: string
  onChange?: (value: number) => void
  onCommit: (value: number) => void
}

export function snap(value: number, min: number, max: number, step: number) {
  const stepped = Math.round((value - min) / step) * step + min
  return Math.min(max, Math.max(min, stepped))
}
