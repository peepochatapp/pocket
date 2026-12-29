import { requireOptionalNativeModule, type NativeModule } from 'expo'
import { Platform } from 'react-native'

export type BackgroundConnectionEvents = {
  onTick: (event: { at: number }) => void
  onStopPressed: () => void
  onTaskRemoved: () => void
  onServiceStopped: (event: { reason: string }) => void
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
  key: string
  channelLogin: string
  title: string
  body: string
  url: string
  avatarUrl?: string
}

declare class BackgroundConnectionModule extends NativeModule<BackgroundConnectionEvents> {
  start(options: BackgroundConnectionStartOptions): boolean
  stop(): void
  isRunning(): boolean
  areNotificationsEnabled(): boolean
  openNotificationSettings(): void
  showChatNotification?(options: ChatNotificationOptions): boolean
  cancelChannelNotifications?(channelLogin: string): void
  cancelAllChatNotifications?(): void
  isDataSaverEnabled?(): boolean
  getMaxCpuFrequencyKhz?(): number | null
}

export const BackgroundConnection =
  Platform.OS === 'android'
    ? requireOptionalNativeModule<BackgroundConnectionModule>('BackgroundConnection')
    : null
