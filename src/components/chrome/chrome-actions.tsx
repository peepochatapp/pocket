import { createContext, useContext } from 'react'

/** Things the app shell can do for screens inside it. */
export type ChromeActions = {
  openAddChannel: () => void
}

const ChromeActionsContext = createContext<ChromeActions | null>(null)

export const ChromeActionsProvider = ChromeActionsContext.Provider

export function useChromeActions(): ChromeActions | null {
  return useContext(ChromeActionsContext)
}
