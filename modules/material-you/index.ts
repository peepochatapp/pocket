import { requireOptionalNativeModule, type NativeModule } from 'expo'
import { Platform } from 'react-native'

export type TonalPalette = Record<string, string>

export type SystemPalette = {
  accent1: TonalPalette
  neutral1: TonalPalette
  neutral2: TonalPalette
}

declare class MaterialYouModule extends NativeModule {
  getPalette(): SystemPalette | null
}

const MaterialYou =
  Platform.OS === 'android' ? requireOptionalNativeModule<MaterialYouModule>('MaterialYou') : null

export function getSystemPalette(): SystemPalette | null {
  try {
    return MaterialYou?.getPalette() ?? null
  } catch {
    return null
  }
}
