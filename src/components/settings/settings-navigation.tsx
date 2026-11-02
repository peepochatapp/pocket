import { createContext, useContext } from 'react'

export type SettingsPageId =
  | 'appearance'
  | 'chat'
  | 'services'
  | 'notifications'
  | 'pings'
  | 'nicknames'
  | 'performance'
  | 'data'
  | 'about'

const SettingsNavigationContext = createContext<(page: SettingsPageId) => void>(() => {})

export const SettingsNavigationProvider = SettingsNavigationContext.Provider

/** Opens another settings page on top of this one; back returns here. */
export function useOpenSettingsPage() {
  return useContext(SettingsNavigationContext)
}
