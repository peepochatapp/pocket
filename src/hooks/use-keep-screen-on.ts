import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake'
import { useEffect, useState } from 'react'
import { AppState } from 'react-native'

import { usePerformance } from '@/context/performance-context'
import { useLiveStream } from '@/hooks/chat/use-chat'

const TAG = 'pocket-chat'

function useAppActive() {
  const [active, setActive] = useState(AppState.currentState === 'active')
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setActive(state === 'active'))
    return () => subscription.remove()
  }, [])
  return active
}

/**
 * Keeps the screen on while chat is showing, per Settings → Performance &
 * battery. Only while Pocket is in the foreground: the lock goes as soon as
 * it's hidden, so the background service never holds it.
 */
export function useKeepScreenOn(channelLogin: string, chatVisible: boolean) {
  const { keepScreenOn } = usePerformance()
  const live = useLiveStream(keepScreenOn === 'live' ? channelLogin : null) !== null
  const active = useAppActive()
  const wanted =
    active && chatVisible && Boolean(channelLogin) && (keepScreenOn === 'chat' || (keepScreenOn === 'live' && live))

  useEffect(() => {
    if (!wanted) return
    activateKeepAwakeAsync(TAG).catch(() => {})
    return () => {
      deactivateKeepAwake(TAG).catch(() => {})
    }
  }, [wanted])
}
