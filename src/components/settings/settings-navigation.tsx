import { createContext, useContext } from 'react'

export type SettingsPageId =
  | 'appearance'
  | 'chat'
  | 'player'
  | 'services'
  | 'notifications'
  | 'pings'
  | 'nicknames'
  | 'performance'
  | 'data'
  | 'about'

const SettingsNavigationContext = createContext<(page: SettingsPageId) => void>(() => {})

export const SettingsNavigationProvider = SettingsNavigationContext.Provider

export function useOpenSettingsPage() {
  return useContext(SettingsNavigationContext)
}
