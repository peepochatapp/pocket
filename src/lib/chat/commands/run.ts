import {
  ANNOUNCEMENT_COLORS,
  findCommand,
  parseCommand,
  splitFirst,
  usageLine,
} from '@/lib/chat/commands/definitions'
import { hasScope, type SelfChannelRole } from '@/lib/chat/moderation'
import { DEFAULT_SLOW_MODE_SECONDS } from '@/lib/chat/room-modes'
import { userTargetFromLogin, type UserCardTarget } from '@/lib/chat/user-card'
import type { TwitchAccount } from '@/lib/peepochat/config'
import { fetchIvrModVip } from '@/lib/twitch/ivr'
import {
  banTwitchUser,
  cancelTwitchRaid,
  clearTwitchChat,
  createTwitchStreamMarker,
  fetchTwitchUsersByLogin,
  sendTwitchAnnouncement,
  sendTwitchShoutout,
  setTwitchModerator,
  setTwitchVip,
  startTwitchCommercial,
  startTwitchRaid,
  unbanTwitchUser,
  updateTwitchChatSettings,
  type ChatSettingsPatch,
  type TwitchUser,
} from '@/lib/twitch/twitch-api'
import { blockedUsers } from '@/lib/twitch/blocked-users'

const DEFAULT_TIMEOUT_SECONDS = 10 * 60
const DEFAULT_COMMERCIAL_SECONDS = 30
const MAX_COMMERCIAL_SECONDS = 180

export const COMMAND_SCOPES = {
  announcements: 'moderator:manage:announcements',
  chatSettings: 'moderator:manage:chat_settings',
  chatMessages: 'moderator:manage:chat_messages',
  shoutouts: 'moderator:manage:shoutouts',
  bannedUsers: 'moderator:manage:banned_users',
  moderators: 'channel:manage:moderators',
  vips: 'channel:manage:vips',
  commercial: 'channel:edit:commercial',
  raids: 'channel:manage:raids',
  broadcast: 'channel:manage:broadcast',
  blockedUsers: 'user:manage:blocked_users',
} as const

export type CommandResult =
  | { kind: 'feedback'; level: 'info' | 'error'; message: string }
  | { kind: 'me'; text: string }
  | { kind: 'open-user-card'; target: UserCardTarget }

export type CommandContext = {
  account: TwitchAccount | null
  channelLogin: string
  broadcasterId: string | null
  role: SelfChannelRole | null
}

/** Thrown inside a command to stop with an error line in chat. */
class CommandError extends Error {}

const info = (message: string): CommandResult => ({ kind: 'feedback', level: 'info', message })

export function missingScopeMessage(scope: string) {
  return `Missing permission (${scope}). Sign out and sign back in to grant updated scopes.`
}

export function isChannelBroadcaster(account: TwitchAccount | null, context: Omit<CommandContext, 'account'>) {
  if (!account) return false
  return (
    (context.broadcasterId !== null && account.id === context.broadcasterId) ||
    account.login.toLowerCase() === context.channelLogin.toLowerCase() ||
    Boolean(context.role?.isBroadcaster)
  )
}

export function canModerateChannel(account: TwitchAccount | null, context: Omit<CommandContext, 'account'>) {
  return isChannelBroadcaster(account, context) || Boolean(account && context.role?.isModerator)
}

function stripAt(login: string) {
  return login.replace(/^@/, '').trim()
}

/**
 * Runs a slash command. Every outcome is a result, never a throw: errors come
 * back as `feedback` with level `error`.
 */
export async function runChatCommand(input: string, context: CommandContext): Promise<CommandResult> {
  const parsed = parseCommand(input)
  const command = parsed ? findCommand(parsed.name) : null
  if (!parsed || !command) {
    return { kind: 'feedback', level: 'error', message: `Unknown command: /${parsed?.name ?? ''}` }
  }
  try {
    return await run(command.name, parsed.args, context)
  } catch (error) {
    const message = error instanceof Error && error.message ? error.message : 'Command failed.'
    return { kind: 'feedback', level: 'error', message }
  }
}

async function run(name: string, args: string, context: CommandContext): Promise<CommandResult> {
  const { account, channelLogin } = context
  if (!account) throw new CommandError('Sign in with Twitch to use chat commands.')
  const auth = { accessToken: account.accessToken, clientId: account.clientId }

  const usage = () => new CommandError(`Usage: ${usageLine(findCommand(name)!)}`)
  const requireScope = (scope: string) => {
    if (!hasScope(account, scope)) throw new CommandError(missingScopeMessage(scope))
  }
  const requireModerator = (message = 'You must be a moderator to use this command.') => {
    if (!canModerateChannel(account, context)) throw new CommandError(message)
  }
  const requireBroadcaster = (message: string) => {
    if (!isChannelBroadcaster(account, context)) throw new CommandError(message)
  }
  const requireUser = async (): Promise<TwitchUser> => {
    const login = stripAt(splitFirst(args)[0])
    if (!login) throw usage()
    const [user] = await fetchTwitchUsersByLogin([login], auth.accessToken, auth.clientId)
    if (!user) throw new CommandError(`User "${login}" was not found.`)
    return user
  }

  // Commands that don't need the channel's ID.
  switch (name) {
    case 'me':
      if (!args) throw usage()
      return { kind: 'me', text: args }
    case 'mods':
    case 'vips': {
      const { mods, vips } = await fetchIvrModVip(channelLogin, true)
      const users = name === 'mods' ? mods : vips
      const label = name === 'mods' ? 'Moderators' : 'VIPs'
      return info(`${label}: ${users.length > 0 ? users.map((user) => user.login).join(', ') : '(none)'}`)
    }
    case 'user': {
      const user = await requireUser()
      return {
        kind: 'open-user-card',
        target: { ...userTargetFromLogin(user.login, user.displayName), userId: user.id },
      }
    }
    case 'block':
    case 'unblock': {
      requireScope(COMMAND_SCOPES.blockedUsers)
      const user = await requireUser()
      if (user.id === account.id) throw new CommandError('You cannot block yourself.')
      await blockedUsers.setBlocked(account, { id: user.id, login: user.login }, name === 'block')
      return info(`${name === 'block' ? 'Blocked' : 'Unblocked'} ${user.login}.`)
    }
  }

  const broadcasterId = context.broadcasterId
  if (!broadcasterId) throw new CommandError('Channel information is not available yet.')
  const moderatorId = account.id

  switch (name) {
    case 'announce': {
      requireModerator('You must be a moderator to send announcements.')
      requireScope(COMMAND_SCOPES.announcements)
      if (!args) throw usage()
      const [first, rest] = splitFirst(args)
      const color = first.toLowerCase()
      const hasColor = (ANNOUNCEMENT_COLORS as readonly string[]).includes(color)
      if (hasColor && !rest) throw usage()
      await sendTwitchAnnouncement({
        broadcasterId,
        moderatorId,
        message: hasColor ? rest : args,
        color: hasColor ? color : undefined,
        ...auth,
      })
      return info('Announcement sent.')
    }

    case 'ban':
    case 'timeout': {
      requireModerator()
      requireScope(COMMAND_SCOPES.bannedUsers)
      const user = await requireUser()
      let reason = splitFirst(args)[1]
      let durationSeconds: number | undefined
      if (name === 'timeout') {
        const [durationToken, rest] = splitFirst(reason)
        const parsed = parseDuration(durationToken)
        if (parsed !== null) {
          durationSeconds = parsed
          reason = rest
        }
        durationSeconds ??= DEFAULT_TIMEOUT_SECONDS
      }
      await banTwitchUser({
        broadcasterId,
        moderatorId,
        userId: user.id,
        durationSeconds,
        reason: reason || undefined,
        ...auth,
      })
      return info(`${name === 'ban' ? 'Banned' : 'Timed out'} ${user.login}.`)
    }

    case 'unban':
    case 'untimeout': {
      requireModerator()
      requireScope(COMMAND_SCOPES.bannedUsers)
      const user = await requireUser()
      await unbanTwitchUser({ broadcasterId, moderatorId, userId: user.id, ...auth })
      return info(`Removed timeout/ban for ${user.login}.`)
    }

    case 'clear':
      requireModerator('You must be a moderator to clear chat.')
      requireScope(COMMAND_SCOPES.chatMessages)
      await clearTwitchChat({ broadcasterId, moderatorId, ...auth })
      return info('Chat cleared.')

    case 'emoteonly':
    case 'emoteonlyoff':
    case 'subscribers':
    case 'subscribersoff':
    case 'uniquechat':
    case 'uniquechatoff':
    case 'followers':
    case 'followersoff':
    case 'slow':
    case 'slowoff': {
      requireModerator('You must be a moderator to update chat settings.')
      requireScope(COMMAND_SCOPES.chatSettings)
      const settings = chatSettingsFor(name, splitFirst(args)[0])
      await updateTwitchChatSettings({ broadcasterId, moderatorId, settings, ...auth })
      return info(`Updated chat setting (${name}).`)
    }

    case 'commercial': {
      requireBroadcaster('Only the broadcaster can start a commercial.')
      requireScope(COMMAND_SCOPES.commercial)
      const length = parsePositive(splitFirst(args)[0], DEFAULT_COMMERCIAL_SECONDS)
      const result = await startTwitchCommercial({
        broadcasterId,
        length: Math.min(length, MAX_COMMERCIAL_SECONDS),
        ...auth,
      })
      const retry = result.retryAfter > 0 ? ` Next commercial available in ${result.retryAfter}s.` : ''
      return info(`Commercial started (${result.length}s).${retry}`)
    }

    case 'marker': {
      requireModerator('You must be the broadcaster or a moderator to add a marker.')
      requireScope(COMMAND_SCOPES.broadcast)
      const marker = await createTwitchStreamMarker({ userId: broadcasterId, description: args, ...auth })
      return info(`Stream marker created at ${marker.positionSeconds}s.`)
    }

    case 'mod':
    case 'unmod': {
      requireBroadcaster('Only the broadcaster can manage moderators.')
      requireScope(COMMAND_SCOPES.moderators)
      const user = await requireUser()
      await setTwitchModerator({ broadcasterId, userId: user.id, moderator: name === 'mod', ...auth })
      return info(`${name === 'mod' ? 'Added' : 'Removed'} ${user.login} as a moderator.`)
    }

    case 'vip':
    case 'unvip': {
      requireBroadcaster('Only the broadcaster can manage VIPs.')
      requireScope(COMMAND_SCOPES.vips)
      const user = await requireUser()
      await setTwitchVip({ broadcasterId, userId: user.id, vip: name === 'vip', ...auth })
      return info(`${name === 'vip' ? 'Added' : 'Removed'} ${user.login} as a VIP.`)
    }

    case 'raid': {
      requireBroadcaster('Only the broadcaster can start a raid.')
      requireScope(COMMAND_SCOPES.raids)
      const user = await requireUser()
      await startTwitchRaid({ fromBroadcasterId: broadcasterId, toBroadcasterId: user.id, ...auth })
      return info(`Raid started to ${user.login}.`)
    }

    case 'unraid':
      requireBroadcaster('Only the broadcaster can cancel a raid.')
      requireScope(COMMAND_SCOPES.raids)
      await cancelTwitchRaid({ broadcasterId, ...auth })
      return info('Raid cancelled.')

    case 'shoutout': {
      requireModerator('You must be a moderator to send a shoutout.')
      requireScope(COMMAND_SCOPES.shoutouts)
      const user = await requireUser()
      await sendTwitchShoutout({
        fromBroadcasterId: broadcasterId,
        toBroadcasterId: user.id,
        moderatorId,
        ...auth,
      })
      return info(`Shoutout sent to ${user.login}.`)
    }

    default:
      throw new CommandError(`Unknown command: /${name}`)
  }
}

function parsePositive(value: string, fallback: number): number {
  if (!value) return fallback
  const parsed = Number.parseInt(value, 10)
  if (!Number.isFinite(parsed) || parsed <= 0) throw new CommandError(`"${value}" is not a valid number.`)
  return parsed
}

const DURATION_UNITS: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86_400, w: 604_800 }

/** "600", "10m", "1h", like Twitch's /timeout. Null when it isn't a duration (so it's part of the reason). */
function parseDuration(value: string): number | null {
  const match = /^(\d+)([smhdw]?)$/i.exec(value)
  if (!match) return null
  const seconds = Number.parseInt(match[1]!, 10) * DURATION_UNITS[(match[2] || 's').toLowerCase()]!
  return seconds > 0 ? seconds : null
}

function chatSettingsFor(name: string, amount: string): ChatSettingsPatch {
  switch (name) {
    case 'emoteonly':
      return { emoteMode: true }
    case 'emoteonlyoff':
      return { emoteMode: false }
    case 'subscribers':
      return { subscriberMode: true }
    case 'subscribersoff':
      return { subscriberMode: false }
    case 'uniquechat':
      return { uniqueChatMode: true }
    case 'uniquechatoff':
      return { uniqueChatMode: false }
    case 'followers':
      return { followerMode: true, followerModeDuration: /^0+$/.test(amount) ? 0 : parsePositive(amount, 0) }
    case 'followersoff':
      return { followerMode: false }
    case 'slow':
      return { slowMode: true, slowModeWaitTime: parsePositive(amount, DEFAULT_SLOW_MODE_SECONDS) }
    default:
      return { slowMode: false }
  }
}
