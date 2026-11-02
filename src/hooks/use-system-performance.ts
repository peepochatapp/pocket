import { requireOptionalNativeModule, type NativeModule } from 'expo'
import { useEffect, useState } from 'react'
import { AccessibilityInfo, AppState, Platform } from 'react-native'
import { useReducedMotion } from 'react-native-reanimated'

import type { SystemPerformanceState } from '@/lib/performance/performance'

import { BackgroundConnection } from '../../modules/background-connection'

type ExpoBatteryEvents = {
  'Expo.powerModeDidChange': (event: { lowPowerMode: boolean }) => void
}

declare class ExpoBatteryModule extends NativeModule<ExpoBatteryEvents> {
  isLowPowerModeEnabledAsync(): Promise<boolean>
}

// expo-battery's JS throws on import when its native side is missing, so
// builds made before it was added would crash. Look the module up instead.
const ExpoBattery =
  Platform.OS === 'android' ? requireOptionalNativeModule<ExpoBatteryModule>('ExpoBattery') : null

function readDataSaver() {
  return BackgroundConnection?.isDataSaverEnabled?.() ?? false
}

/**
 * Android's Remove animations, Battery Saver and Data Saver, kept current.
 * Each is also re-read when Pocket comes back, in case an event was missed.
 */
export function useSystemPerformance(): SystemPerformanceState {
  // Reanimated read the setting at startup; use that until the live value arrives.
  const reducedAtStart = useReducedMotion()
  const [reduceMotion, setReduceMotion] = useState(reducedAtStart)
  const [powerSave, setPowerSave] = useState(false)
  const [dataSaver, setDataSaver] = useState(readDataSaver)

  useEffect(() => {
    let mounted = true
    const refresh = () => {
      void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
        if (mounted) setReduceMotion(value)
      })
      void ExpoBattery?.isLowPowerModeEnabledAsync()
        .then((value) => {
          if (mounted) setPowerSave(value)
        })
        .catch(() => {})
      setDataSaver(readDataSaver())
    }
    refresh()

    const subscriptions = [
      AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion),
      AppState.addEventListener('change', (state) => {
        if (state === 'active') refresh()
      }),
    ]
    const power = ExpoBattery?.addListener('Expo.powerModeDidChange', (event) => setPowerSave(event.lowPowerMode))
    const data = BackgroundConnection?.addListener('onDataSaverChanged', (event) => setDataSaver(event.enabled))
    return () => {
      mounted = false
      for (const subscription of subscriptions) subscription.remove()
      power?.remove()
      data?.remove()
    }
  }, [])

  return { reduceMotion, powerSave, dataSaver }
}
