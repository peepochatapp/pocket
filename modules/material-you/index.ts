import { requireOptionalNativeModule, type NativeModule } from 'expo'
import { Platform } from 'react-native'

/** Shade (0 = white … 1000 = black) to #RRGGBB. */
export type TonalPalette = Record<string, string>

export type SystemPalette = {
  accent1: TonalPalette
  neutral1: TonalPalette
  neutral2: TonalPalette
}

declare class MaterialYouModule extends NativeModule {
  getPalette(): SystemPalette | null
}

/** Null off Android, or in a build made before the module was added. */
const MaterialYou =
  Platform.OS === 'android' ? requireOptionalNativeModule<MaterialYouModule>('MaterialYou') : null

/**
 * The device's wallpaper-derived palette, read fresh on each call.
 * Null before Android 12 or when the module is missing.
 */
export function getSystemPalette(): SystemPalette | null {
  try {
    return MaterialYou?.getPalette() ?? null
  } catch {
    return null
  }
}
