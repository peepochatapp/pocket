import { requireOptionalNativeModule, type NativeModule } from 'expo'
import { Platform } from 'react-native'

export type StreamWindowEvents = {
  onPictureInPictureChange: (event: { active: boolean; dismissed: boolean }) => void
  onVisibilityChange: (event: { visible: boolean }) => void
}

export type PictureInPictureOptions = {
  enabled: boolean
  autoEnter: boolean
  aspectWidth: number
  aspectHeight: number
}

declare class StreamWindowModule extends NativeModule<StreamWindowEvents> {
  isPictureInPictureSupported(): boolean
  isInPictureInPicture(): boolean
  configurePictureInPicture(options: PictureInPictureOptions): Promise<void>
  enterPictureInPicture(): Promise<boolean>
  setFullscreen(enabled: boolean): Promise<void>
}

export const StreamWindow =
  Platform.OS === 'android' ? requireOptionalNativeModule<StreamWindowModule>('StreamWindow') : null
