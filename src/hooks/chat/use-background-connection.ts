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
/** Set when Android said "never ask again"; only system settings can turn notifications on then. */
const PERMISSION_BLOCKED_KEY = 'peepochat-pocket::notification-permission-blocked'

/**
 * `allowed`: Pocket can post. `ask`: the permission prompt can still be shown.
 * `blocked`: off in system settings, or the prompt was refused for good.
 */
export type NotificationAccess = 'allowed' | 'ask' | 'blocked'

async function requestPermission(): Promise<boolean> {
  await setJsonItem(PERMISSION_ASKED_KEY, true)
  const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS)
  await setJsonItem(PERMISSION_BLOCKED_KEY, result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN)
  return result === PermissionsAndroid.RESULTS.GRANTED
}

export async function getNotificationAccess(): Promise<NotificationAccess> {
  if (Platform.OS !== 'android') return 'allowed'
  const enabled = BackgroundConnection?.areNotificationsEnabled() ?? true
  if (enabled) return 'allowed'
  // Before Android 13 there's no prompt: notifications are only turned off in settings.
  if (Platform.Version < 33) return 'blocked'
  // Granted but still off means the user switched them off in settings.
  if (await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS)) return 'blocked'
  return (await getJsonItem<boolean>(PERMISSION_BLOCKED_KEY)) ? 'blocked' : 'ask'
}

/**
 * Shows the permission prompt if Android still allows it. Asking again after
 * "never ask again" just returns straight away, so it's safe to try.
 */
export async function requestNotificationAccess(): Promise<NotificationAccess> {
  const current = await getNotificationAccess()
  if (current === 'allowed' || Platform.OS !== 'android' || Platform.Version < 33) return current
  if (await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS)) return current
  await requestPermission()
  return getNotificationAccess()
}

/** Asks for POST_NOTIFICATIONS once. Without it the service still runs; its notification is just hidden. */
export async function requestNotificationPermission(force = false): Promise<boolean> {
  if (Platform.OS !== 'android' || Platform.Version < 33) return true
  const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
  if (await PermissionsAndroid.check(permission)) return true
  if (!force && (await getJsonItem<boolean>(PERMISSION_ASKED_KEY))) return false
  return requestPermission()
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
  const { account, channels, config, setupComplete } = usePeepochat()
  // Waits for onboarding, which asks about notifications itself.
  const enabled =
    config.performance.stayConnectedInBackground && Boolean(account?.accessToken) && setupComplete
  const askForNotifications = config.highlights.systemNotificationsEnabled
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
    // Turned off in Pocket: don't nag. The service runs either way.
    if (askForNotifications) void requestNotificationPermission().catch(() => {})
  }, [appState, askForNotifications, channelCount, enabled])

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
