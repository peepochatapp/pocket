import { requireOptionalNativeModule, type NativeModule } from 'expo'
import { Platform } from 'react-native'

declare class SystemFontsModule extends NativeModule {
  getFontFamilies(): string[]
}

/** Null off Android, or in a build made before the module was added. */
const SystemFonts =
  Platform.OS === 'android' ? requireOptionalNativeModule<SystemFontsModule>('SystemFonts') : null

let cached: readonly string[] | null = null

/**
 * Named font families installed on the device, like `serif` or `google-sans`.
 * The system default isn't included. Empty when the module is missing.
 */
export function getSystemFontFamilies(): readonly string[] {
  if (cached) return cached
  try {
    cached = SystemFonts?.getFontFamilies() ?? []
  } catch {
    cached = []
  }
  return cached
}
