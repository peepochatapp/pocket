import { z } from 'zod'

import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'

export const PEEPOCHAT_POCKET_STORAGE_KEY = 'peepochat-pocket::config'
export const PEEPOCHAT_POCKET_SCHEMA_VERSION = 1

export const LIVE_MESSAGES_PER_CHANNEL_MIN = 20
export const LIVE_MESSAGES_PER_CHANNEL_MAX = 500
export const LIVE_MESSAGES_PER_CHANNEL_DEFAULT = 200
export const CHAT_FONT_SIZE_MIN = 10
export const CHAT_FONT_SIZE_MAX = 24
export const CHAT_FONT_SIZE_DEFAULT = 14
export const CHAT_EMOTE_SCALE_MIN = 10
export const CHAT_EMOTE_SCALE_MAX = 24
export const CHAT_EMOTE_SCALE_DEFAULT = 14
export const NICKNAME_MAX_LENGTH = 25

// Every field falls back to its default instead of failing the whole parse.
// Peepochat and Pocket add and remove options on their own schedules, so a
// backup from either client (or an older Pocket) should never be rejected
// over one unknown value.

const bool = (fallback: boolean) => z.boolean().catch(fallback)

function oneOf<const T extends readonly [string, ...string[]]>(values: T, fallback: T[number]) {
  return z.enum(values).catch(fallback)
}

/** Out-of-range numbers are clamped rather than reset. */
function intInRange(min: number, max: number, fallback: number) {
  return z
    .number()
    .catch(fallback)
    .transform((value) => (Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback))
}

/** An object whose missing or malformed fields take their defaults. */
function section<T extends z.ZodRawShape>(shape: T) {
  const schema = z.object(shape)
  return schema.catch(() => schema.parse({}))
}

/** An array that drops bad entries instead of failing as a whole. */
function listOf<T extends z.ZodType>(item: T) {
  return z
    .array(z.unknown())
    .catch([])
    .transform((items) =>
      items.flatMap((entry) => {
        const parsed = item.safeParse(entry)
        return parsed.success ? [parsed.data as z.output<T>] : []
      })
    )
}

const NICKNAME_PATTERN = /^[A-Za-z0-9_]{1,25}$/
const TWITCH_LOGIN_PATTERN = /^[A-Za-z0-9_]{3,25}$/

export function isValidNickname(value: string) {
  return NICKNAME_PATTERN.test(value)
}

export function isValidTwitchLogin(value: string) {
  return TWITCH_LOGIN_PATTERN.test(value)
}

export const twitchAccountSchema = z.object({
  id: z.string(),
  login: z.string(),
  displayName: z.string(),
  profileImageUrl: z.string().catch(''),
  bannerImageUrl: z.string().catch(''),
  accessToken: z.string().catch(''),
  clientId: z.string().catch(''),
  scopes: z.array(z.string()).catch([]),
})

export const twitchChannelSchema = z.object({
  login: z.string(),
  displayName: z.string().optional().catch(undefined),
  profileImageUrl: z.string().optional().catch(undefined),
  /** Show the sidebar's unread dot for this channel. Mention badges always show. */
  unreadIndicators: z.boolean().optional().catch(undefined),
  /** Overrides the global live notification setting for this channel. */
  liveNotifications: z.boolean().optional().catch(undefined),
})

const twitchSchema = section({
  account: twitchAccountSchema.nullable().catch(null),
  channels: listOf(twitchChannelSchema),
  activeChannelLogin: z.string().catch(''),
})

export const THEME_OPTIONS = ['system', 'light', 'dark'] as const
export const TIMESTAMP_FORMAT_OPTIONS = ['24-hour', '12-hour', '12-hour-meridiem', 'none'] as const
export const DELETED_MESSAGES_OPTIONS = ['strikethrough', 'show-on-hover', 'remove'] as const
export const GIF_MESSAGE_OPTIONS = ['display', 'links', 'disabled'] as const
export const CHAT_MODES_OPTIONS = ['when-permitted', 'always', 'hidden'] as const

/** Pocket-only. Peepochat keeps its theme outside of backups. */
const appearanceSchema = section({
  theme: oneOf(THEME_OPTIONS, 'system'),
  /** Material You: build the theme from the wallpaper on Android 12+. Off uses Peepochat's purple. */
  dynamicColors: bool(true),
})

export const KEEP_SCREEN_ON_OPTIONS = ['off', 'chat', 'live'] as const
export const CHAT_UPDATE_SPEED_OPTIONS = ['smooth', 'balanced', 'battery'] as const
export const EMOTE_QUALITY_OPTIONS = ['system', 'standard', 'low'] as const
/** Follow the Android setting, or override it either way. */
export const SYSTEM_TOGGLE_OPTIONS = ['system', 'on', 'off'] as const
/** Minutes in the background before 7TV live emote updates pause. */
export const SEVENTV_PAUSE_OPTIONS = ['never', '1', '5', '15', '60'] as const

/** Pocket-only, and tied to this phone, so restoring a backup keeps the current values. */
const performanceSchema = section({
  /** Keep chat connected with a foreground service while Pocket is in the background. */
  stayConnectedInBackground: bool(true),
  keepScreenOn: oneOf(KEEP_SCREEN_ON_OPTIONS, 'off'),
  /** Off shows the first frame of animated emotes, badges and GIFs. */
  animateEmotes: bool(true),
  /** How often new messages are added to the list. */
  chatUpdateSpeed: oneOf(CHAT_UPDATE_SPEED_OPTIONS, 'smooth'),
  /** 'system' loads smaller images while Android Data Saver is on. */
  emoteQuality: oneOf(EMOTE_QUALITY_OPTIONS, 'system'),
  /** 'system' follows Android's "Remove animations". */
  reduceMotion: oneOf(SYSTEM_TOGGLE_OPTIONS, 'system'),
  pauseSevenTvInBackground: oneOf(SEVENTV_PAUSE_OPTIONS, '5'),
  /** 'system' turns on with Android Battery Saver. */
  batterySaver: oneOf(SYSTEM_TOGGLE_OPTIONS, 'system'),
})

// Field names below match Peepochat's config so backups map one-to-one.

const chatSchema = section({
  messageTimestampFormat: oneOf(TIMESTAMP_FORMAT_OPTIONS, '24-hour'),
  recentMessagesEnabled: bool(true),
  alternatingRowBackgrounds: bool(false),
  messageSeparators: bool(false),
  fontFamily: z.string().max(200).catch(''),
  fontSizePx: intInRange(CHAT_FONT_SIZE_MIN, CHAT_FONT_SIZE_MAX, CHAT_FONT_SIZE_DEFAULT),
  emoteScale: intInRange(CHAT_EMOTE_SCALE_MIN, CHAT_EMOTE_SCALE_MAX, CHAT_EMOTE_SCALE_DEFAULT),
  linkEmoteScaleToFontSize: bool(true),
  maxLiveMessagesPerChannel: intInRange(
    LIVE_MESSAGES_PER_CHANNEL_MIN,
    LIVE_MESSAGES_PER_CHANNEL_MAX,
    LIVE_MESSAGES_PER_CHANNEL_DEFAULT
  ),
  messageQuickActions: section({
    copyEnabled: bool(true),
    replyEnabled: bool(true),
    deleteEnabled: bool(true),
    timeoutEnabled: bool(false),
    banEnabled: bool(false),
  }),
  deletedMessagesBehavior: oneOf(DELETED_MESSAGES_OPTIONS, 'strikethrough'),
  gifMessageAppearance: oneOf(GIF_MESSAGE_OPTIONS, 'display'),
  chatModesVisibility: oneOf(CHAT_MODES_OPTIONS, 'when-permitted'),
  /** Pocket-only: emote chips while typing a word. Peepochat ignores it in backups. */
  inlineEmoteSuggestions: bool(true),
  clearChatWhenInstructed: bool(true),
  hideBlockedUsers: bool(true),
  showSuspiciousActivity: bool(true),
  emotes: section({
    bttvEnabled: bool(true),
    ffzEnabled: bool(true),
    seventvEnabled: bool(true),
    showUnlistedEmotes: bool(true),
    zeroWidthEmotesEnabled: bool(true),
    liveEmoteUpdatesEnabled: bool(true),
  }),
  badges: section({
    twitchEnabled: bool(true),
    owoMemberEnabled: bool(true),
  }),
})

const pingRuleSchema = z.object({
  id: z.string().min(1),
  pattern: z.string().max(500),
  enabled: bool(true),
  notify: bool(true),
})

const highlightsSchema = section({
  unreadIndicatorsEnabled: bool(true),
  liveIndicatorsEnabled: bool(true),
  livePushNotificationsEnabled: bool(false),
  pingPushNotificationsEnabled: bool(true),
  /**
   * Pocket-only master switch for Android notifications. Off, pings and
   * go-lives still land in the notification center. Peepochat ignores it in backups.
   */
  systemNotificationsEnabled: bool(true),
  pingOnUsernameMention: bool(true),
  highlightPingedMessages: bool(true),
  pings: listOf(pingRuleSchema),
})

const nicknameEntrySchema = z.object({
  login: z.string().transform((login) => login.trim().toLowerCase()).refine(isValidTwitchLogin),
  nickname: z.string().transform((nickname) => nickname.trim()).refine(isValidNickname),
})

const nicknamesSchema = section({
  entries: listOf(nicknameEntrySchema),
})

const appConfigSchema = z.object({
  schemaVersion: z.literal(PEEPOCHAT_POCKET_SCHEMA_VERSION).catch(PEEPOCHAT_POCKET_SCHEMA_VERSION),
  updatedAt: z.string().catch(() => new Date().toISOString()),
  twitch: twitchSchema,
  appearance: appearanceSchema,
  performance: performanceSchema,
  chat: chatSchema,
  highlights: highlightsSchema,
  nicknames: nicknamesSchema,
  /**
   * Peepochat settings Pocket doesn't use (splits, player, sounds, ...), kept
   * from the last restored backup so exporting doesn't drop them.
   */
  peepochatExtras: z.record(z.string(), z.unknown()).catch({}),
})

export type TwitchAccount = z.infer<typeof twitchAccountSchema>
export type TwitchChannel = z.infer<typeof twitchChannelSchema>
export type TwitchConfig = z.infer<typeof twitchSchema>
export type AppearanceConfig = z.infer<typeof appearanceSchema>
export type PerformanceConfig = z.infer<typeof performanceSchema>
export type ChatConfig = z.infer<typeof chatSchema>
export type HighlightsConfig = z.infer<typeof highlightsSchema>
export type PingRule = z.infer<typeof pingRuleSchema>
export type NicknameEntry = z.infer<typeof nicknameEntrySchema>
export type NicknamesConfig = z.infer<typeof nicknamesSchema>
export type AppConfig = z.infer<typeof appConfigSchema>
export type ThemePreference = AppearanceConfig['theme']
export type MessageTimestampFormat = ChatConfig['messageTimestampFormat']
export type DeletedMessagesBehavior = ChatConfig['deletedMessagesBehavior']
export type GifMessageAppearance = ChatConfig['gifMessageAppearance']
export type KeepScreenOn = PerformanceConfig['keepScreenOn']
export type ChatUpdateSpeed = PerformanceConfig['chatUpdateSpeed']
export type EmoteQuality = PerformanceConfig['emoteQuality']
export type SystemToggle = PerformanceConfig['reduceMotion']
export type SevenTvPause = PerformanceConfig['pauseSevenTvInBackground']

/** The settings sections a user can change, i.e. everything but the session. */
export type SettingsSection = 'appearance' | 'performance' | 'chat' | 'highlights' | 'nicknames'

/** A channel's own choice wins; otherwise the global setting decides. */
export function isLiveNotificationsEnabledForChannel(config: AppConfig, login: string) {
  const channel = config.twitch.channels.find((entry) => entry.login === login)
  return channel?.liveNotifications ?? config.highlights.livePushNotificationsEnabled
}

export function createDefaultConfig(): AppConfig {
  return appConfigSchema.parse({})
}

/** Always succeeds: anything unreadable falls back to defaults. */
export function parseAppConfig(value: unknown): AppConfig {
  const input = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  return normalizeConfig(appConfigSchema.parse(input))
}

export function createPingRuleId() {
  return `ping-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function normalizeConfig(config: AppConfig): AppConfig {
  // Keep the original objects when nothing changes, so memos downstream hold.
  const unique = new Map<string, TwitchChannel>()
  let channelsChanged = false
  for (const channel of config.twitch.channels) {
    const login = normalizeChannelLogin(channel.login)
    if (!login) {
      channelsChanged = true
      continue
    }
    // Duplicates: the later entry wins but keeps the first one's position.
    if (unique.has(login)) channelsChanged = true
    if (login === channel.login) {
      unique.set(login, channel)
    } else {
      channelsChanged = true
      unique.set(login, { ...channel, login })
    }
  }
  const normalizedChannels = channelsChanged ? [...unique.values()] : config.twitch.channels

  const active = normalizeChannelLogin(config.twitch.activeChannelLogin)
  const activeChannelLogin =
    active && unique.has(active)
      ? active
      : (normalizedChannels[0]?.login ?? '')

  const twitch =
    channelsChanged || activeChannelLogin !== config.twitch.activeChannelLogin
      ? { ...config.twitch, channels: normalizedChannels, activeChannelLogin }
      : config.twitch

  // One nickname per user, and no two users sharing a nickname.
  const seenLogins = new Set<string>()
  const seenNicknames = new Set<string>()
  const nicknameEntries = config.nicknames.entries.filter((entry) => {
    const nicknameKey = entry.nickname.toLowerCase()
    if (seenLogins.has(entry.login) || seenNicknames.has(nicknameKey)) return false
    seenLogins.add(entry.login)
    seenNicknames.add(nicknameKey)
    return true
  })
  const nicknames =
    nicknameEntries.length === config.nicknames.entries.length
      ? config.nicknames
      : { ...config.nicknames, entries: nicknameEntries }

  const chat =
    config.chat.linkEmoteScaleToFontSize && config.chat.emoteScale !== config.chat.fontSizePx
      ? { ...config.chat, emoteScale: config.chat.fontSizePx }
      : config.chat

  if (twitch === config.twitch && chat === config.chat && nicknames === config.nicknames) {
    return config
  }
  return { ...config, twitch, chat, nicknames }
}
