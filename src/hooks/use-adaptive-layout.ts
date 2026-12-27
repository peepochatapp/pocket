import { useWindowDimensions } from 'react-native'
import { useSafeAreaFrame } from 'react-native-safe-area-context'

export const WIDE_LAYOUT_MIN_WIDTH = 600
export const SHEET_MAX_WIDTH = 560
export const SIDE_PANEL_WIDTH = 420

const SETTINGS_LIST_MIN_WIDTH = 280
const SETTINGS_LIST_MAX_WIDTH = 380
const SETTINGS_LIST_FRACTION = 0.36

export function isWideLayout(width: number) {
  return width >= WIDE_LAYOUT_MIN_WIDTH
}

export const FLOATING_LAYOUT_MIN_HEIGHT = 560

export function isFloatingLayout(width: number, height: number) {
  return isWideLayout(width) && height >= FLOATING_LAYOUT_MIN_HEIGHT
}

export function useFloatingLayout() {
  const { width, height } = useWindowDimensions()
  return isFloatingLayout(width, height)
}

export function useWideLayout() {
  return isWideLayout(useWindowDimensions().width)
}

/** Goes by the space the app actually has, so it also covers external displays and multi-window. */
export function useCanSplit() {
  return isWideLayout(useSafeAreaFrame().width)
}

export function useSheetWidth() {
  const { width } = useWindowDimensions()
  return isWideLayout(width) ? Math.min(width, SHEET_MAX_WIDTH) : width
}

export function useSidePanelWidth() {
  const { width } = useWindowDimensions()
  return isWideLayout(width) ? Math.min(width, SIDE_PANEL_WIDTH) : width
}

export function settingsListWidth(width: number) {
  return Math.round(
    Math.min(
      SETTINGS_LIST_MAX_WIDTH,
      Math.max(SETTINGS_LIST_MIN_WIDTH, width * SETTINGS_LIST_FRACTION),
    ),
  )
}
