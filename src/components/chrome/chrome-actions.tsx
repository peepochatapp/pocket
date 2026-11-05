import { createContext, useContext } from 'react'

export type ChromeActions = {
  openAddChannel: () => void
}

const ChromeActionsContext = createContext<ChromeActions | null>(null)

export const ChromeActionsProvider = ChromeActionsContext.Provider

export function useChromeActions(): ChromeActions | null {
  return useContext(ChromeActionsContext)
}
