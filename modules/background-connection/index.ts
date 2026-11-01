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
}

export type BackgroundConnectionStartOptions = {
  title: string
  text: string
  stopLabel: string
  tickIntervalMs: number
}

declare class BackgroundConnectionModule extends NativeModule<BackgroundConnectionEvents> {
  start(options: BackgroundConnectionStartOptions): boolean
  stop(): void
  isRunning(): boolean
  areNotificationsEnabled(): boolean
  openNotificationSettings(): void
}

/** Null off Android, or in a build made before the module was added. */
export const BackgroundConnection =
  Platform.OS === 'android' ? requireOptionalNativeModule<BackgroundConnectionModule>('BackgroundConnection') : null
