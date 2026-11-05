import { useEffect, useRef, useState } from 'react'
import { AppState, PermissionsAndroid, Platform } from 'react-native'

import { BackgroundConnection } from '../../../modules/background-connection'
import { usePeepochat } from '@/context/peepochat-context'
import { chatStore } from '@/lib/chat/chat-store'
import { devChatLogger } from '@/lib/dev-logger'
import { getJsonItem, setJsonItem } from '@/lib/peepochat/storage'

const TICK_INTERVAL_MS = 15_000
const PERMISSION_ASKED_KEY = 'peepochat-pocket::notification-permission-asked'
const PERMISSION_BLOCKED_KEY = 'peepochat-pocket::notification-permission-blocked'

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
  if (Platform.Version < 33) return 'blocked'
  if (await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS))
    return 'blocked'
  return (await getJsonItem<boolean>(PERMISSION_BLOCKED_KEY)) ? 'blocked' : 'ask'
}

export async function requestNotificationAccess(): Promise<NotificationAccess> {
  const current = await getNotificationAccess()
  if (current === 'allowed' || Platform.OS !== 'android' || Platform.Version < 33) return current
  if (await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS))
    return current
  await requestPermission()
  return getNotificationAccess()
}

export async function requestNotificationPermission(force = false): Promise<boolean> {
  if (Platform.OS !== 'android' || Platform.Version < 33) return true
  const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
  if (await PermissionsAndroid.check(permission)) return true
  if (!force && (await getJsonItem<boolean>(PERMISSION_ASKED_KEY))) return false
  return requestPermission()
}

export function useBackgroundConnection() {
  const { account, channels, config, setupComplete } = usePeepochat()
  const enabled =
    config.performance.stayConnectedInBackground && Boolean(account?.accessToken) && setupComplete
  const askForNotifications = config.highlights.systemNotificationsEnabled
  const channelCount = channels.length
  const [appState, setAppState] = useState(AppState.currentState)
  const stoppedByUser = useRef(false)

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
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
        channelCount === 1
          ? 'Staying connected to 1 channel'
          : `Staying connected to ${channelCount} channels`,
      stopLabel: 'Stop',
      tickIntervalMs: TICK_INTERVAL_MS,
    })
    devChatLogger.debug('background:service-start', { started })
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
        if (AppState.currentState !== 'active') chatStore.suspend()
      }),
      module.addListener('onServiceStopped', ({ reason }) => {
        devChatLogger.debug('background:service-stopped', { reason })
        stoppedByUser.current = true
      }),
      module.addListener('onTaskRemoved', () => chatStore.saveCache(true)),
    ]
    return () => {
      for (const subscription of subscriptions) subscription.remove()
    }
  }, [])
}
