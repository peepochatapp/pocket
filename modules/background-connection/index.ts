import { requireOptionalNativeModule, type NativeModule } from 'expo'
import { Platform } from 'react-native'

export type BackgroundConnectionEvents = {
  /** Sent on an interval while the service runs, even when JS timers are paused. */
  onTick: (event: { at: number }) => void
  /** The notification's Stop action was pressed. The service has already stopped. */
  onStopPressed: () => void
  /** Swiped away in recents. The process is killed shortly after. */
  onTaskRemoved: () => void
  /** Android stopped the service on its own (e.g. a type time limit). */
  onServiceStopped: (event: { reason: string }) => void
  /** Android Data Saver was turned on or off. */
  onDataSaverChanged: (event: { enabled: boolean }) => void
}

export type BackgroundConnectionStartOptions = {
  title: string
  text: string
  stopLabel: string
  tickIntervalMs: number
}

export type ChatNotificationOptions = {
  kind: 'ping' | 'live'
  /** Unique per notification; the same key replaces the earlier one. */
  key: string
  channelLogin: string
  title: string
  body: string
  /** Opened in Pocket when the notification is tapped. */
  url: string
}

declare class BackgroundConnectionModule extends NativeModule<BackgroundConnectionEvents> {
  start(options: BackgroundConnectionStartOptions): boolean
  stop(): void
  isRunning(): boolean
  areNotificationsEnabled(): boolean
  openNotificationSettings(): void
  /** Returns false when notifications are off or the permission is missing. Missing in builds made before notifications. */
  showChatNotification?(options: ChatNotificationOptions): boolean
  /** Clears a channel's ping and live notifications. */
  cancelChannelNotifications?(channelLogin: string): void
  cancelAllChatNotifications?(): void
  /** Android Data Saver is on and Pocket isn't exempt. Missing in builds made before performance settings. */
  isDataSaverEnabled?(): boolean
}

/** Null off Android, or in a build made before the module was added. */
export const BackgroundConnection =
  Platform.OS === 'android' ? requireOptionalNativeModule<BackgroundConnectionModule>('BackgroundConnection') : null
