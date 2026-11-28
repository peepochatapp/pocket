import * as Haptics from 'expo-haptics'
import { Platform } from 'react-native'

const { AndroidHaptics } = Haptics
const ANDROID_14 = 34
const androidLevel = Platform.OS === 'android' ? Number(Platform.Version) : 0

function perform(modern: Haptics.AndroidHaptics, legacy: Haptics.AndroidHaptics) {
  if (Platform.OS === 'android') {
    const type = androidLevel >= ANDROID_14 ? modern : legacy
    Haptics.performAndroidHapticsAsync(type).catch(() => {})
    return
  }
  if (Platform.OS === 'ios') Haptics.selectionAsync().catch(() => {})
}

export function toggleHaptic(on: boolean) {
  perform(on ? AndroidHaptics.Toggle_On : AndroidHaptics.Toggle_Off, AndroidHaptics.Context_Click)
}

export function selectionHaptic() {
  perform(AndroidHaptics.Segment_Tick, AndroidHaptics.Clock_Tick)
}

export function stepHaptic(frequent: boolean) {
  perform(
    frequent ? AndroidHaptics.Segment_Frequent_Tick : AndroidHaptics.Segment_Tick,
    AndroidHaptics.Clock_Tick,
  )
}

export function thresholdHaptic() {
  perform(AndroidHaptics.Context_Click, AndroidHaptics.Context_Click)
}
