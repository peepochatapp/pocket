import type { TwitchChatModesPatch } from '@/lib/twitch/twitch-chat'

export type ChatModes = {
  emoteOnly: boolean
  subscribersOnly: boolean
  followersOnly: boolean
  followersOnlyMinutes: number
  slowMode: boolean
  slowModeSeconds: number
  uniqueMode: boolean
}

export type ChatModeKey = 'emoteOnly' | 'subscribersOnly' | 'followersOnly' | 'slowMode' | 'uniqueMode'

export const DEFAULT_CHAT_MODES: ChatModes = {
  emoteOnly: false,
  subscribersOnly: false,
  followersOnly: false,
  followersOnlyMinutes: 0,
  slowMode: false,
  slowModeSeconds: 0,
  uniqueMode: false,
}

export const DEFAULT_SLOW_MODE_SECONDS = 30
export const DEFAULT_FOLLOWERS_ONLY_MINUTES = 10

export const CHAT_MODE_ROWS: { key: ChatModeKey; label: string; description: string }[] = [
  { key: 'emoteOnly', label: 'Emote only', description: 'Messages can only contain emotes.' },
  { key: 'subscribersOnly', label: 'Subscribers only', description: 'Only subscribers can chat.' },
  { key: 'followersOnly', label: 'Followers only', description: 'Only followers can chat.' },
  { key: 'slowMode', label: 'Slow mode', description: 'Chatters wait between messages.' },
  { key: 'uniqueMode', label: 'Unique chat', description: 'Blocks copies of recent messages.' },
]

export const FOLLOWERS_ONLY_DURATIONS = [0, 10, 30, 60, 1440, 10080, 43200, 129600] as const
export const SLOW_MODE_DURATIONS = [3, 5, 10, 20, 30, 60, 120] as const

export function mergeChatModes(current: ChatModes | null, patch: TwitchChatModesPatch): ChatModes {
  return { ...(current ?? DEFAULT_CHAT_MODES), ...patch }
}

export function formatFollowersDuration(minutes: number): string {
  if (minutes === 0) return '0 minutes'
  if (minutes === 43200) return '1 month'
  if (minutes === 129600) return '3 months'
  if (minutes % 10080 === 0) return plural(minutes / 10080, 'week')
  if (minutes % 1440 === 0) return plural(minutes / 1440, 'day')
  if (minutes % 60 === 0) return plural(minutes / 60, 'hour')
  return plural(minutes, 'minute')
}

export function formatSlowDuration(seconds: number): string {
  if (seconds > 0 && seconds % 60 === 0) return plural(seconds / 60, 'minute')
  return plural(seconds, 'second')
}

function plural(count: number, unit: string) {
  return `${count} ${unit}${count === 1 ? '' : 's'}`
}

function modeLabel(modes: ChatModes, key: ChatModeKey): string {
  switch (key) {
    case 'emoteOnly':
      return 'emote-only mode'
    case 'subscribersOnly':
      return 'subscribers-only mode'
    case 'followersOnly':
      return modes.followersOnlyMinutes > 0
        ? `followers-only mode (${formatFollowersDuration(modes.followersOnlyMinutes)})`
        : 'followers-only mode'
    case 'slowMode':
      return `slow mode (${formatSlowDuration(modes.slowModeSeconds)})`
    case 'uniqueMode':
      return 'unique chat mode'
  }
}

function joinList(items: string[]): string {
  if (items.length <= 1) return items[0] ?? ''
  if (items.length === 2) return `${items[0]} and ${items[1]}`
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`
}

/** "This room is in slow mode (30 seconds) and emote-only mode." Null when no mode is on. */
export function formatChatModesSummary(modes: ChatModes): string | null {
  const parts = CHAT_MODE_ROWS.filter((row) => modes[row.key]).map((row) => modeLabel(modes, row.key))
  return parts.length > 0 ? `This room is in ${joinList(parts)}.` : null
}

/** One line per mode that turned on, off, or changed its duration. */
export function describeChatModeChanges(previous: ChatModes, next: ChatModes): string[] {
  const lines: string[] = []
  for (const { key } of CHAT_MODE_ROWS) {
    const durationChanged =
      (key === 'slowMode' && previous.slowModeSeconds !== next.slowModeSeconds) ||
      (key === 'followersOnly' && previous.followersOnlyMinutes !== next.followersOnlyMinutes)
    if (next[key] && (!previous[key] || durationChanged)) {
      lines.push(`This room is now in ${modeLabel(next, key)}.`)
    } else if (!next[key] && previous[key]) {
      lines.push(`This room is no longer in ${modeLabel(next, key).replace(/ \(.*\)$/, '')}.`)
    }
  }
  return lines
}

/** Twitch NOTICEs that repeat what the ROOMSTATE messages above already say. */
export const MODE_CHANGE_NOTICE_IDS = new Set([
  'emote_only_on',
  'emote_only_off',
  'subs_on',
  'subs_off',
  'followers_on',
  'followers_on_zero',
  'followers_off',
  'slow_on',
  'slow_off',
  'r9k_on',
  'r9k_off',
])
