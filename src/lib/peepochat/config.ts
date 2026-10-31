import { z } from 'zod'

import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'

export const PEEPOCHAT_POCKET_STORAGE_KEY = 'peepochat-pocket::config'
export const PEEPOCHAT_POCKET_SCHEMA_VERSION = 1
export const LIVE_MESSAGES_PER_CHANNEL_DEFAULT = 200

export const twitchAccountSchema = z.object({
  id: z.string(),
  login: z.string(),
  displayName: z.string(),
  profileImageUrl: z.string(),
  bannerImageUrl: z.string(),
  accessToken: z.string(),
  clientId: z.string(),
  scopes: z.array(z.string()).default([]),
})

export const twitchChannelSchema = z.object({
  login: z.string(),
  displayName: z.string().optional(),
  profileImageUrl: z.string().optional(),
  /** Show the sidebar's unread dot for this channel. Mention badges always show. */
  unreadIndicators: z.boolean().optional(),
})

const twitchSchema = z.object({
  account: twitchAccountSchema.nullable(),
  channels: z.array(twitchChannelSchema),
  activeChannelLogin: z.string(),
})

const chatSchema = z.object({
  maxLiveMessagesPerChannel: z
    .number()
    .int()
    .min(20)
    .max(500)
    .default(LIVE_MESSAGES_PER_CHANNEL_DEFAULT),
})

const appConfigSchema = z.object({
  schemaVersion: z.literal(PEEPOCHAT_POCKET_SCHEMA_VERSION),
  updatedAt: z.string().min(1),
  twitch: twitchSchema,
  chat: chatSchema,
})

export type TwitchAccount = z.infer<typeof twitchAccountSchema>
export type TwitchChannel = z.infer<typeof twitchChannelSchema>
export type TwitchConfig = z.infer<typeof twitchSchema>
export type ChatConfig = z.infer<typeof chatSchema>
export type AppConfig = z.infer<typeof appConfigSchema>

export function createDefaultConfig(): AppConfig {
  return {
    schemaVersion: PEEPOCHAT_POCKET_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    twitch: {
      account: null,
      channels: [],
      activeChannelLogin: '',
    },
    chat: {
      maxLiveMessagesPerChannel: LIVE_MESSAGES_PER_CHANNEL_DEFAULT,
    },
  }
}

export function parseAppConfig(value: unknown): AppConfig | null {
  const parsed = appConfigSchema.safeParse(value)
  if (!parsed.success) {
    return null
  }
  return normalizeConfig(parsed.data)
}

export function normalizeConfig(config: AppConfig): AppConfig {
  const channels = config.twitch.channels
    .map((channel) => ({
      ...channel,
      login: normalizeChannelLogin(channel.login),
    }))
    .filter((channel) => channel.login.length > 0)

  const unique = new Map<string, (typeof channels)[number]>()
  for (const channel of channels) {
    unique.set(channel.login, channel)
  }
  const normalizedChannels = [...unique.values()]

  const active = normalizeChannelLogin(config.twitch.activeChannelLogin)
  const activeChannelLogin =
    active && unique.has(active)
      ? active
      : (normalizedChannels[0]?.login ?? '')

  return {
    ...config,
    twitch: {
      ...config.twitch,
      channels: normalizedChannels,
      activeChannelLogin,
    },
  }
}
