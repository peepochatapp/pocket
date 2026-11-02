import { createContext, useContext, useMemo, type PropsWithChildren } from 'react'
import { ReducedMotionConfig, ReduceMotion } from 'react-native-reanimated'

import { usePeepochat } from '@/context/peepochat-context'
import { useSystemPerformance } from '@/hooks/use-system-performance'
import {
  resolvePerformance,
  type EffectivePerformance,
  type SystemPerformanceState,
} from '@/lib/performance/performance'

type PerformanceContextValue = EffectivePerformance & {
  /** The Android settings the options follow, for showing in settings. */
  system: SystemPerformanceState
}

const PerformanceContext = createContext<PerformanceContextValue | null>(null)

/**
 * Resolves Settings → Performance & battery against Android's own settings.
 * Also applies reduce motion to every Reanimated animation in the app.
 */
export function PerformanceProvider({ children }: PropsWithChildren) {
  const { config } = usePeepochat()
  const { reduceMotion, powerSave, dataSaver } = useSystemPerformance()
  const value = useMemo(() => {
    const system = { reduceMotion, powerSave, dataSaver }
    return { ...resolvePerformance(config.performance, system), system }
  }, [config.performance, reduceMotion, powerSave, dataSaver])

  return (
    <PerformanceContext.Provider value={value}>
      <ReducedMotionConfig mode={value.reduceMotion ? ReduceMotion.Always : ReduceMotion.Never} />
      {children}
    </PerformanceContext.Provider>
  )
}

export function usePerformance(): PerformanceContextValue {
  const value = useContext(PerformanceContext)
  if (!value) throw new Error('usePerformance must be used inside PerformanceProvider')
  return value
}
