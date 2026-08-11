export type TwitchChatModes = {
  emoteOnly: boolean
  subscribersOnly: boolean
  followersOnly: boolean
  followersOnlyMinutes: number
  slowMode: boolean
  slowModeSeconds: number
  uniqueMode: boolean
}

export type TwitchChatModesPatch = Partial<TwitchChatModes>

export const DEFAULT_CHAT_MODES: TwitchChatModes = {
  emoteOnly: false,
  subscribersOnly: false,
  followersOnly: false,
  followersOnlyMinutes: 0,
  slowMode: false,
  slowModeSeconds: 0,
  uniqueMode: false,
}
