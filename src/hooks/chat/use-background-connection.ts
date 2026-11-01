import { useEffect, useRef, useState } from 'react'
import { AppState, PermissionsAndroid, Platform, type AppStateStatus } from 'react-native'

import { BackgroundConnection } from '../../../modules/background-connection'
import { usePeepochat } from '@/context/peepochat-context'
import { chatStore } from '@/lib/chat/chat-store'
import { devChatLogger } from '@/lib/dev-logger'
import { getJsonItem, setJsonItem } from '@/lib/peepochat/storage'

/** How often the service wakes JS while Pocket is hidden. */
const TICK_INTERVAL_MS = 15_000
const PERMISSION_ASKED_KEY = 'peepochat-pocket::notification-permission-asked'

/** Asks for POST_NOTIFICATIONS once. Without it the service still runs; its notification is just hidden. */
export async function requestNotificationPermission(force = false): Promise<boolean> {
  if (Platform.OS !== 'android' || Platform.Version < 33) return true
  const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
  if (await PermissionsAndroid.check(permission)) return true
  if (!force && (await getJsonItem<boolean>(PERMISSION_ASKED_KEY))) return false
  await setJsonItem(PERMISSION_ASKED_KEY, true)
  return (await PermissionsAndroid.request(permission)) === PermissionsAndroid.RESULTS.GRANTED
}

/**
 * Runs the foreground service that keeps Pocket alive in the background, and
 * feeds its ticks to the chat store. Mount once at the app root.
 *
 * Only these stop it: the notification's Stop action, turning the setting
 * off, signing out, or swiping Pocket away in recents (which quits the app).
 * Dismissing the notification doesn't. After Stop, it starts again the next
 * time Pocket comes back to the foreground.
 */
export function useBackgroundConnection() {
  const { account, channels, config } = usePeepochat()
  const enabled = config.performance.stayConnectedInBackground && Boolean(account?.accessToken)
  const channelCount = channels.length
  const [appState, setAppState] = useState<AppStateStatus>(AppState.currentState)
  const stoppedByUser = useRef(false)

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      // Stop holds until Pocket is opened again.
      if (state === 'active') stoppedByUser.current = false
      setAppState(state)
    })
    return () => subscription.remove()
  }, [])

  useEffect(() => {
    const module = BackgroundConnection
    if (!module) return
    if (!enabled) {
      if (module.isRunning()) devChatLogger.debug('background:service-stop', { reason: 'disabled' })
      module.stop()
      return
    }
    // Android 12+ only allows starting it while Pocket is on screen.
    if (appState !== 'active' || stoppedByUser.current) return
    const started = module.start({
      title: 'Peepochat Pocket',
      text:
        channelCount === 1 ? 'Staying connected to 1 channel' : `Staying connected to ${channelCount} channels`,
      stopLabel: 'Stop',
      tickIntervalMs: TICK_INTERVAL_MS,
    })
    devChatLogger.debug('background:service-start', { started })
    void requestNotificationPermission()
  }, [appState, channelCount, enabled])

  useEffect(() => {
    const module = BackgroundConnection
    if (!module) return
    const subscriptions = [
      module.addListener('onTick', ({ at }) => chatStore.pump(at)),
      module.addListener('onStopPressed', () => {
        devChatLogger.debug('background:stop-pressed')
        stoppedByUser.current = true
        // Hidden with no service, Android would freeze the sockets anyway.
        if (AppState.currentState !== 'active') chatStore.suspend()
      }),
      module.addListener('onServiceStopped', ({ reason }) => {
        devChatLogger.debug('background:service-stopped', { reason })
        stoppedByUser.current = true
      }),
      // Swiped away: the process is about to be killed, so save chat now.
      module.addListener('onTaskRemoved', () => chatStore.saveCache(true)),
    ]
    return () => {
      for (const subscription of subscriptions) subscription.remove()
    }
  }, [])
}
