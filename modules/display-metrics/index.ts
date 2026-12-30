import { requireOptionalNativeModule, type NativeModule } from 'expo'
import { Platform } from 'react-native'

declare class DisplayMetricsModule extends NativeModule {
  sync(): void
}

const DisplayMetrics =
  Platform.OS === 'android'
    ? requireOptionalNativeModule<DisplayMetricsModule>('DisplayMetrics')
    : null

export function syncDisplayMetrics() {
  try {
    DisplayMetrics?.sync()
  } catch {}
}
