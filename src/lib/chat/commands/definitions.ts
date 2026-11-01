import type { TextRange } from '@/lib/chat/completion'

export type ChatCommand = {
  name: string
  usage: string
  description: string
  aliases?: string[]
  usageDetail?: string
}

export const ANNOUNCEMENT_COLORS = ['primary', 'blue', 'green', 'orange', 'purple'] as const

/** Same list and wording as Peepochat. */
export const CHAT_COMMANDS: ChatCommand[] = [
  {
    name: 'announce',
    usage: '[color] <message>',
    description: 'Send a chat announcement',
    usageDetail: `Colors: ${ANNOUNCEMENT_COLORS.join(', ')} (if no color or invalid color, primary is used)`,
  },
  { name: 'ban', usage: '<username> [reason]', description: 'Permanently ban a user' },
  { name: 'block', usage: '<username>', description: 'Block a user on Twitch' },
  { name: 'commercial', usage: '[seconds]', description: 'Start a commercial (broadcaster only)' },
  { name: 'clear', usage: '', description: 'Clear all chat messages' },
  { name: 'emoteonly', usage: '', description: 'Emote-only mode on' },
  { name: 'emoteonlyoff', usage: '', description: 'Emote-only mode off' },
  { name: 'followers', usage: '[minutes]', description: 'Followers-only mode on' },
  { name: 'followersoff', usage: '', description: 'Followers-only mode off' },
  { name: 'marker', usage: '[description]', description: 'Add a stream marker' },
  { name: 'me', usage: '<action>', description: 'Send an action message' },
  { name: 'mod', usage: '<username>', description: 'Grant moderator' },
  { name: 'unmod', usage: '<username>', description: 'Remove moderator' },
  { name: 'mods', usage: '', description: 'List channel moderators' },
  { name: 'raid', usage: '<username>', description: 'Raid another channel' },
  { name: 'unraid', usage: '', description: 'Cancel a pending raid' },
  { name: 'slow', usage: '[seconds]', description: 'Slow mode on' },
  { name: 'slowoff', usage: '', description: 'Slow mode off' },
  { name: 'subscribers', usage: '', description: 'Subscribers-only mode on' },
  { name: 'subscribersoff', usage: '', description: 'Subscribers-only mode off' },
  { name: 'timeout', usage: '<username> [seconds] [reason]', description: 'Timeout a user' },
  { name: 'untimeout', usage: '<username>', description: 'Remove a timeout' },
  { name: 'unban', usage: '<username>', description: 'Unban a user' },
  { name: 'unblock', usage: '<username>', description: 'Unblock a user on Twitch' },
  { name: 'uniquechat', usage: '', description: 'Unique chat mode on' },
  { name: 'uniquechatoff', usage: '', description: 'Unique chat mode off' },
  { name: 'vip', usage: '<username>', description: 'Grant VIP' },
  { name: 'vips', usage: '', description: 'List channel VIPs' },
  { name: 'unvip', usage: '<username>', description: 'Remove VIP' },
  { name: 'user', usage: '<username>', description: 'Open a user card' },
  { name: 'shoutout', usage: '<username>', description: 'Send a shoutout', aliases: ['so'] },
]

export function findCommand(token: string): ChatCommand | null {
  const name = token.toLowerCase()
  if (!name) return null
  return CHAT_COMMANDS.find((command) => command.name === name || command.aliases?.includes(name)) ?? null
}

export function usageLine(command: ChatCommand) {
  return command.usage ? `/${command.name} ${command.usage}` : `/${command.name}`
}

export type ParsedCommand = { name: string; args: string }

export function parseCommand(input: string): ParsedCommand | null {
  const trimmed = input.trim()
  if (!trimmed.startsWith('/')) return null
  const body = trimmed.slice(1)
  const space = body.search(/\s/)
  if (space === -1) return { name: body.toLowerCase(), args: '' }
  return { name: body.slice(0, space).toLowerCase(), args: body.slice(space + 1).trim() }
}

/** First whitespace-separated word, and everything after it. */
export function splitFirst(value: string): [string, string] {
  const trimmed = value.trim()
  const space = trimmed.search(/\s/)
  if (space === -1) return [trimmed, '']
  return [trimmed.slice(0, space), trimmed.slice(space + 1).trim()]
}

// ---------- completion ----------

export type CommandCompletion =
  /** Typing the command name: matching commands to pick from. */
  | { kind: 'list'; range: TextRange; commands: ChatCommand[]; exact: boolean }
  /** Typing arguments for a known command. */
  | { kind: 'usage'; command: ChatCommand }

export function findCommandCompletion(text: string, cursor: number): CommandCompletion | null {
  if (!text.startsWith('/')) return null
  const space = text.search(/\s/)
  const end = space === -1 ? text.length : space

  if (cursor > end) {
    const command = findCommand(text.slice(1, end))
    return command ? { kind: 'usage', command } : null
  }

  const query = text.slice(1, end).toLowerCase()
  const commands = CHAT_COMMANDS.filter(
    (command) =>
      command.name.startsWith(query) || command.aliases?.some((alias) => alias.startsWith(query))
  )
  if (commands.length === 0) return null
  return { kind: 'list', range: { start: 0, end }, commands, exact: findCommand(query) !== null }
}
