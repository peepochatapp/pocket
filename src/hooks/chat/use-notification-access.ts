import { useCallback, useEffect, useState } from 'react'
import { AppState } from 'react-native'

import {
  getNotificationAccess,
  requestNotificationAccess,
  type NotificationAccess,
} from '@/hooks/chat/use-background-connection'

/** Android's notification access, rechecked on coming back from system settings. Null until known. */
export function useNotificationAccess() {
  const [access, setAccess] = useState<NotificationAccess | null>(null)
  const refresh = useCallback(() => {
    void getNotificationAccess().then(setAccess, () => {})
  }, [])
  useEffect(() => {
    refresh()
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh()
    })
    return () => subscription.remove()
  }, [refresh])
  const request = useCallback(async () => {
    const next = await requestNotificationAccess()
    setAccess(next)
    return next
  }, [])
  return [access, request] as const
}
