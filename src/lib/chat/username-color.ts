/**
 * Username colors, ported from Peepochat's `getReadableUsernameColor`.
 * Colors are nudged until they reach 4.5:1 contrast with the chat background.
 */

// Twitch assigns one of these when a user never picked a color.
const TWITCH_DEFAULT_COLORS = [
  '#FF0000',
  '#0000FF',
  '#008000',
  '#B22222',
  '#FF7F50',
  '#9ACD32',
  '#FF4500',
  '#2E8B57',
  '#DAA520',
  '#D2691E',
  '#5F9EA0',
  '#1E90FF',
  '#FF69B4',
  '#8A2BE2',
  '#00FF7F',
]

type Rgb = { r: number; g: number; b: number; luminance: number }

const cache = new Map<string, string>()
// Custom colors are unbounded over a long session in a busy chat.
const CACHE_LIMIT = 4096

export function defaultUsernameColor(login: string): string {
  let hash = 0
  for (let index = 0; index < login.length; index += 1) {
    hash = (hash * 31 + login.charCodeAt(index)) | 0
  }
  return TWITCH_DEFAULT_COLORS[Math.abs(hash) % TWITCH_DEFAULT_COLORS.length]!
}

export function readableUsernameColor(
  color: string | null,
  login: string,
  background: string
): string {
  const base = color || defaultUsernameColor(login)
  const key = `${background}|${base}`
  const cached = cache.get(key)
  if (cached) return cached
  if (cache.size >= CACHE_LIMIT) cache.clear()

  const foreground = parseHex(base)
  const backdrop = parseHex(background)
  if (!foreground || !backdrop) {
    cache.set(key, base)
    return base
  }

  if (contrastRatio(foreground, backdrop) >= 4.5) {
    cache.set(key, base)
    return base
  }

  const lighten = backdrop.luminance < 0.5
  let adjusted = foreground
  for (let step = 0; step < 12; step += 1) {
    const delta = lighten ? 18 : -18
    adjusted = withLuminance({
      r: clamp(adjusted.r + delta),
      g: clamp(adjusted.g + delta),
      b: clamp(adjusted.b + delta),
    })
    if (contrastRatio(adjusted, backdrop) >= 4.5) {
      const hex = toHex(adjusted)
      cache.set(key, hex)
      return hex
    }
  }

  cache.set(key, base)
  return base
}

function parseHex(value: string): Rgb | null {
  const raw = value.trim().replace('#', '')
  if (raw.length !== 3 && raw.length !== 6) return null
  const hex =
    raw.length === 3
      ? raw
          .split('')
          .map((char) => char + char)
          .join('')
      : raw
  const r = Number.parseInt(hex.slice(0, 2), 16)
  const g = Number.parseInt(hex.slice(2, 4), 16)
  const b = Number.parseInt(hex.slice(4, 6), 16)
  if (![r, g, b].every(Number.isFinite)) return null
  return withLuminance({ r, g, b })
}

function withLuminance(color: Omit<Rgb, 'luminance'>): Rgb {
  const [r, g, b] = [color.r, color.g, color.b].map((channel) => {
    const value = channel / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return { ...color, luminance: 0.2126 * r! + 0.7152 * g! + 0.0722 * b! }
}

function contrastRatio(a: Rgb, b: Rgb) {
  const lighter = Math.max(a.luminance, b.luminance)
  const darker = Math.min(a.luminance, b.luminance)
  return (lighter + 0.05) / (darker + 0.05)
}

function toHex(color: Rgb) {
  return `#${[color.r, color.g, color.b]
    .map((channel) => clamp(channel).toString(16).padStart(2, '0'))
    .join('')}`
}

function clamp(value: number) {
  return Math.min(255, Math.max(0, Math.round(value)))
}
