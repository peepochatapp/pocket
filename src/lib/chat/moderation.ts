import type { TwitchAccount } from '@/lib/peepochat/config'

export const MODERATION_SCOPES = {
  bans: 'moderator:manage:banned_users',
  moderators: 'channel:manage:moderators',
  vips: 'channel:manage:vips',
} as const

export const TIMEOUT_PRESETS = [
  { label: '30 seconds', short: '30s', seconds: 30 },
  { label: '1 minute', short: '1m', seconds: 60 },
  { label: '10 minutes', short: '10m', seconds: 600 },
  { label: '1 hour', short: '1h', seconds: 3600 },
  { label: '12 hours', short: '12h', seconds: 43_200 },
  { label: '1 day', short: '1d', seconds: 86_400 },
  { label: '1 week', short: '7d', seconds: 604_800 },
] as const

export const CHATLOGS_URL = 'https://logs.rcw.lol'

export function chatlogsChannelUrl(channelLogin: string) {
  return `${CHATLOGS_URL}/?channel=${encodeURIComponent(channelLogin)}`
}

export function chatlogsUserUrl(channelLogin: string, userLogin: string) {
  return `${CHATLOGS_URL}/?channel=${encodeURIComponent(channelLogin)}&user=${encodeURIComponent(userLogin)}`
}

export function twitchChannelUrl(login: string) {
  return `https://www.twitch.tv/${encodeURIComponent(login.toLowerCase())}`
}

export function twitchReportUrl(login: string) {
  return `${twitchChannelUrl(login)}/report`
}

export function hasScope(account: TwitchAccount | null, scope: string) {
  return Boolean(account?.scopes.includes(scope))
}

export type SelfChannelRole = {
  isBroadcaster: boolean
  isModerator: boolean
  isVip: boolean
}

export type ModerationTarget = {
  userId: string | null
  login: string
  isModerator: boolean
}

export type ModerationAccess = {
  canBan: boolean
  canManageMods: boolean
  canManageVips: boolean
  needsReauth: boolean
}

const NO_ACCESS: ModerationAccess = {
  canBan: false,
  canManageMods: false,
  canManageVips: false,
  needsReauth: false,
}

export function moderationAccess({
  account,
  channelLogin,
  self,
  target,
}: {
  account: TwitchAccount | null
  channelLogin: string
  self: SelfChannelRole | null
  target: ModerationTarget
}): ModerationAccess {
  if (!account) return NO_ACCESS
  const isSelf =
    (target.userId !== null && target.userId === account.id) ||
    target.login.toLowerCase() === account.login.toLowerCase()
  const targetIsBroadcaster = target.login.toLowerCase() === channelLogin.toLowerCase()
  if (isSelf || targetIsBroadcaster) return NO_ACCESS

  const isBroadcaster =
    account.login.toLowerCase() === channelLogin.toLowerCase() || Boolean(self?.isBroadcaster)
  const isModerator = Boolean(self?.isModerator)
  const hasRole = isBroadcaster || (isModerator && !target.isModerator)
  if (!hasRole) return NO_ACCESS

  const canBan = hasScope(account, MODERATION_SCOPES.bans)
  const canManageMods = isBroadcaster && hasScope(account, MODERATION_SCOPES.moderators)
  const canManageVips = isBroadcaster && hasScope(account, MODERATION_SCOPES.vips)
  return {
    canBan,
    canManageMods,
    canManageVips,
    needsReauth: !canBan || (isBroadcaster && (!canManageMods || !canManageVips)),
  }
}
