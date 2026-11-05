import { requireOptionalNativeModule, type NativeModule } from 'expo'
import { Platform } from 'react-native'

declare class SystemFontsModule extends NativeModule {
  getFontFamilies(): string[]
}

const SystemFonts =
  Platform.OS === 'android' ? requireOptionalNativeModule<SystemFontsModule>('SystemFonts') : null

let cached: readonly string[] | null = null

export function getSystemFontFamilies(): readonly string[] {
  if (cached) return cached
  try {
    cached = SystemFonts?.getFontFamilies() ?? []
  } catch {
    cached = []
  }
  return cached
}
