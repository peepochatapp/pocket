import { Platform, type TextStyle } from 'react-native'

import { FontFamily } from '@/constants/fonts'

import { getSystemFontFamilies } from '../../../modules/system-fonts'

export type FontWeightName = keyof typeof FontFamily
export type ChatFonts = Readonly<Record<FontWeightName, TextStyle>>

export const SYSTEM_FONT_VALUE = 'system-ui'

export type ChatFontChoice =
  { kind: 'outfit' } | { kind: 'system' } | { kind: 'installed'; family: string }

const OUTFIT: ChatFontChoice = { kind: 'outfit' }

const SYSTEM_NAMES = new Set([
  'system-ui',
  'sans-serif',
  'ui-sans-serif',
  '-apple-system',
  'blinkmacsystemfont',
])
const GENERIC_NAMES: Record<string, string> = {
  mono: 'monospace',
  'ui-monospace': 'monospace',
  'ui-serif': 'serif',
}

const WEIGHTS: Record<FontWeightName, TextStyle['fontWeight']> = {
  regular: '400',
  medium: '500',
  semiBold: '600',
  bold: '700',
  extraBold: '800',
}

function resolveName(name: string, installed: readonly string[]): ChatFontChoice | null {
  const lower = name
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim()
    .toLowerCase()
  if (!lower) return null
  if (SYSTEM_NAMES.has(lower)) return { kind: 'system' }
  const wanted = GENERIC_NAMES[lower] ?? lower
  const family = installed.find((entry) => entry.toLowerCase() === wanted)
  return family ? { kind: 'installed', family } : null
}

export function resolveChatFont(
  value: string,
  installed = getSystemFontFamilies(),
): ChatFontChoice | null {
  const trimmed = value.trim()
  if (!trimmed || trimmed === 'default') return OUTFIT
  for (const name of trimmed.split(',')) {
    const choice = resolveName(name, installed)
    if (choice) return choice
  }
  return null
}

export function chatFontValue(choice: ChatFontChoice): string {
  if (choice.kind === 'outfit') return ''
  if (choice.kind === 'system') return SYSTEM_FONT_VALUE
  return choice.family
}

function buildFonts(choice: ChatFontChoice): ChatFonts {
  if (choice.kind === 'outfit') {
    return {
      regular: { fontFamily: FontFamily.regular },
      medium: { fontFamily: FontFamily.medium },
      semiBold: { fontFamily: FontFamily.semiBold },
      bold: { fontFamily: FontFamily.bold },
      extraBold: { fontFamily: FontFamily.extraBold },
    }
  }
  const fontFamily =
    choice.kind === 'installed'
      ? choice.family
      : Platform.select({ ios: 'System', default: 'sans-serif' })
  const entries = (Object.keys(WEIGHTS) as FontWeightName[]).map((weight) => [
    weight,
    { fontFamily, fontWeight: WEIGHTS[weight] },
  ])
  return Object.fromEntries(entries) as ChatFonts
}

export const OUTFIT_FONTS = buildFonts(OUTFIT)

const cache = new Map<string, ChatFonts>()

export function chatFontStyles(choice: ChatFontChoice): ChatFonts {
  if (choice.kind === 'outfit') return OUTFIT_FONTS
  const key = chatFontValue(choice)
  let fonts = cache.get(key)
  if (!fonts) {
    fonts = buildFonts(choice)
    cache.set(key, fonts)
  }
  return fonts
}

export function fontFamilyLabel(family: string) {
  return family
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(' ')
}
