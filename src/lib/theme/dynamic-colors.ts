import { AppState } from 'react-native'

import { Colors, type ThemeColors } from '@/constants/theme'

import {
  getSystemPalette,
  type SystemPalette,
  type TonalPalette,
} from '../../../modules/material-you'

type Scheme = 'light' | 'dark'
type PaletteName = keyof SystemPalette
type Tone = readonly [PaletteName, number]

const SHADE_TONES = [0, 10, 50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000].map((shade) => ({
  shade: String(shade),
  tone: 100 - shade / 10,
}))

function hexToRgb(hex: string) {
  const value = parseInt(hex.slice(1), 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255] as const
}

function rgbToHex(rgb: readonly number[]) {
  return `#${rgb
    .map((c) => Math.round(c).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`
}

function toneOf(palette: TonalPalette, tone: number) {
  for (let i = 0; i < SHADE_TONES.length - 1; i++) {
    const lighter = SHADE_TONES[i]
    const darker = SHADE_TONES[i + 1]
    if (tone > lighter.tone || tone < darker.tone) continue
    const t = (lighter.tone - tone) / (lighter.tone - darker.tone)
    const a = hexToRgb(palette[lighter.shade])
    const b = hexToRgb(palette[darker.shade])
    return rgbToHex(a.map((c, k) => c + (b[k] - c) * t))
  }
  return palette[tone >= 100 ? '0' : '1000']
}

const TONE_TOLERANCE = 10
const HUE_TOLERANCE = 60
const MIN_HUE_CHROMA = 12

function linearize(channel: number) {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function labF(t: number) {
  return t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 / 116) * t + 16 / 116
}

function toLab(hex: string) {
  const [r, g, b] = hexToRgb(hex).map(linearize)
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883
  const fy = labF(y)
  return { l: 116 * fy - 16, a: 500 * (labF(x) - fy), b: 200 * (fy - labF(z)) }
}

function hueDistance(a: number, b: number) {
  const d = Math.abs(a - b) % 360
  return d > 180 ? 360 - d : d
}

function isTonalPalette(palette: TonalPalette | undefined, checkHue: boolean) {
  if (!palette) return false
  const hues: number[] = []
  for (const { shade, tone } of SHADE_TONES) {
    const hex = palette[shade]
    if (!/^#[0-9A-Fa-f]{6}$/.test(hex)) return false
    const lab = toLab(hex)
    if (Math.abs(lab.l - tone) > TONE_TOLERANCE) return false
    if (Math.hypot(lab.a, lab.b) >= MIN_HUE_CHROMA) {
      hues.push(((Math.atan2(lab.b, lab.a) * 180) / Math.PI + 360) % 360)
    }
  }
  if (!checkHue) return true
  return hues.every((a) => hues.every((b) => hueDistance(a, b) <= HUE_TOLERANCE))
}

function isMaterialPalette(palette: SystemPalette) {
  return (
    isTonalPalette(palette.accent1, true) &&
    isTonalPalette(palette.neutral1, false) &&
    isTonalPalette(palette.neutral2, false)
  )
}

function withAlpha(hex: string, alpha: number) {
  const [r, g, b] = hexToRgb(hex)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

const ROLES: Record<Scheme, Partial<Record<keyof ThemeColors, Tone>>> = {
  light: {
    text: ['neutral1', 6],
    textSecondary: ['neutral2', 45],
    background: ['neutral1', 96],
    backgroundElement: ['neutral2', 92],
    backgroundSelected: ['neutral2', 88],
    border: ['neutral2', 88],
    divider: ['neutral2', 90],
    primary: ['accent1', 40],
    primaryForeground: ['accent1', 99],
    primaryContainer: ['accent1', 90],
    onPrimaryContainer: ['accent1', 10],
    secondaryContainer: ['neutral2', 88],
    onSecondaryContainer: ['neutral2', 10],
    inverseSurface: ['neutral1', 20],
    inverseOnSurface: ['neutral1', 95],
    inversePrimary: ['accent1', 80],
    sidebar: ['neutral1', 96],
    sidebarText: ['neutral1', 6],
    chromeButton: ['neutral2', 92],
    chromeButtonBorder: ['neutral2', 88],
    inputBorder: ['neutral2', 82],
    chatBackground: ['neutral1', 98],
    chatRowAlt: ['neutral1', 94],
    chatMessage: ['neutral1', 12],
    chatTimestamp: ['neutral2', 47],
    chatColon: ['neutral2', 47],
    chatLink: ['accent1', 35],
    chatNotice: ['neutral2', 94],
    chatAnnouncementBody: ['neutral1', 96],
    shineBase: ['accent1', 35],
    shine: ['accent1', 50],
    card: ['neutral1', 100],
    cardBorder: ['neutral2', 90],
    tray: ['neutral2', 94],
  },
  dark: {
    text: ['neutral1', 98],
    textSecondary: ['neutral2', 70],
    background: ['neutral1', 10],
    backgroundElement: ['neutral2', 14],
    backgroundSelected: ['neutral2', 20],
    border: ['neutral2', 20],
    divider: ['neutral2', 16],
    primary: ['accent1', 35],
    primaryForeground: ['accent1', 98],
    primaryContainer: ['accent1', 30],
    onPrimaryContainer: ['accent1', 90],
    secondaryContainer: ['neutral2', 28],
    onSecondaryContainer: ['neutral2', 90],
    inverseSurface: ['neutral1', 90],
    inverseOnSurface: ['neutral1', 20],
    inversePrimary: ['accent1', 40],
    sidebar: ['neutral1', 10],
    sidebarText: ['neutral1', 98],
    chromeButton: ['neutral2', 14],
    chromeButtonBorder: ['neutral2', 19],
    inputBorder: ['neutral2', 20],
    chatBackground: ['neutral1', 5],
    chatRowAlt: ['neutral1', 8],
    chatMessage: ['neutral1', 92],
    chatTimestamp: ['neutral2', 62],
    chatColon: ['neutral2', 62],
    chatLink: ['accent1', 75],
    chatNotice: ['neutral2', 10],
    chatAnnouncementBody: ['neutral1', 7],
    shineBase: ['accent1', 30],
    shine: ['accent1', 45],
    card: ['neutral1', 12],
    cardBorder: ['neutral2', 16],
    tray: ['neutral1', 7],
  },
}

function buildColors(palette: SystemPalette, scheme: Scheme): ThemeColors {
  const colors: ThemeColors = { ...Colors[scheme] }
  for (const [role, [name, tone]] of Object.entries(ROLES[scheme]) as [keyof ThemeColors, Tone][]) {
    colors[role] = toneOf(palette[name], tone)
  }
  colors.chatMentionHighlight =
    scheme === 'light'
      ? withAlpha(toneOf(palette.accent1, 40), 0.12)
      : withAlpha(toneOf(palette.accent1, 60), 0.16)
  return colors
}

let enabled = true
let palette: SystemPalette | null | undefined
let paletteKey = ''
let themes: Record<Scheme, ThemeColors> | null = null
const listeners = new Set<() => void>()

function readPalette() {
  const system = getSystemPalette()
  const next = system && isMaterialPalette(system) ? system : null
  const key = next ? JSON.stringify(next) : ''
  if (palette !== undefined && key === paletteKey) return false
  palette = next
  paletteKey = key
  themes = next ? { light: buildColors(next, 'light'), dark: buildColors(next, 'dark') } : null
  return true
}

function notify() {
  listeners.forEach((listener) => listener())
}

AppState.addEventListener('change', (state) => {
  if (state === 'active' && readPalette()) notify()
})

export function isDynamicColorAvailable() {
  if (palette === undefined) readPalette()
  return palette !== null
}

export function setDynamicColorsEnabled(value: boolean) {
  if (value === enabled) return
  enabled = value
  notify()
}

export function subscribeDynamicColors(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getDynamicThemes() {
  if (!enabled) return null
  if (palette === undefined) readPalette()
  return themes
}
