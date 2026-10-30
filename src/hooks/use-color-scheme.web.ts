import { useSyncExternalStore } from 'react'
import { useColorScheme as useRNColorScheme } from 'react-native'

const subscribe = () => () => {}

export function useColorScheme() {
  // False during static rendering, true once running in the browser.
  const hasHydrated = useSyncExternalStore(
    subscribe,
    () => true,
    () => false
  )

  const colorScheme = useRNColorScheme()

  if (hasHydrated) {
    return colorScheme
  }

  return 'light'
}
