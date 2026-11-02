import type { ChatMessageRow, ChatRow } from '@/lib/chat/chat-store'
import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'

/**
 * Tag-based chat search, ported from Peepochat's `chat-search.ts`. A query is
 * filters (`in:`, `from:`, `role:`, `has:`) plus free keywords; every keyword
 * must match the message text or the sender's name.
 */

export const CHAT_SEARCH_FILTER_KEYS = ['in', 'from', 'role', 'has'] as const

export type ChatSearchFilterKey = (typeof CHAT_SEARCH_FILTER_KEYS)[number]

export type ChatSearchFilter = {
  key: ChatSearchFilterKey
  value: string
}

type ParsedFilter = ChatSearchFilter & { start: number; end: number }

export type ParsedChatSearchQuery = {
  filters: ParsedFilter[]
  keywords: string[]
}

export type ChatSearchToken = {
  start: number
  end: number
  text: string
}

export type ChatSearchChannel = {
  login: string
  displayName: string
  profileImageUrl?: string
}

export type ChatSearchUser = {
  userName: string
  displayName: string
}

export type ChatSearchSuggestion =
  | { kind: 'filter'; id: string; insert: string; key: ChatSearchFilterKey; description: string }
  | { kind: 'channel'; id: string; insert: string; channel: ChatSearchChannel | null }
  | { kind: 'user'; id: string; insert: string; user: ChatSearchUser }
  | { kind: 'value'; id: string; insert: string; label: string }

export type ChatSearchResult = {
  row: ChatMessageRow
  /** Normalized login of the channel the message is in. */
  channel: string
}

export const FILTER_DESCRIPTIONS: Record<ChatSearchFilterKey, string> = {
  in: 'Search a channel',
  from: 'Messages from a user',
  role: 'Filter by badge role',
  has: 'Messages containing something',
}

const ROLE_VALUES = [
  { value: 'mod', label: 'Moderators' },
  { value: 'vip', label: 'VIPs' },
  { value: 'subscriber', label: 'Subscribers' },
  { value: 'broadcaster', label: 'Broadcaster' },
]

const HAS_VALUES = [
  { value: 'link', label: 'Links' },
  { value: 'emote', label: 'Emotes' },
  { value: 'gif', label: 'GIFs' },
  { value: 'mention', label: 'Mentions' },
]

const MAX_VALUE_SUGGESTIONS = 12
const URL_PATTERN = /(?:https?:\/\/|www\.)\S+/i
const MENTION_PATTERN = /(?:^|\s)@[A-Za-z0-9_]{1,25}/

function isFilterKey(value: string): value is ChatSearchFilterKey {
  return (CHAT_SEARCH_FILTER_KEYS as readonly string[]).includes(value)
}

function isWhitespace(char: string) {
  return char === ' ' || char === '\t' || char === '\n'
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function parseChatSearchQuery(raw: string): ParsedChatSearchQuery {
  const filters: ParsedFilter[] = []
  const keywords: string[] = []
  const length = raw.length
  let index = 0

  const readQuoted = () => {
    index += 1
    const start = index
    while (index < length && raw[index] !== '"') index += 1
    const value = raw.slice(start, index)
    if (index < length) index += 1
    return value
  }

  const readUnquoted = () => {
    const start = index
    while (index < length && !isWhitespace(raw[index]!)) index += 1
    return raw.slice(start, index)
  }

  while (index < length) {
    while (index < length && isWhitespace(raw[index]!)) index += 1
    if (index >= length) break

    const tokenStart = index
    if (raw[index] === '"') {
      const phrase = readQuoted().trim()
      if (phrase) keywords.push(phrase)
      continue
    }

    let tokenEnd = index
    while (tokenEnd < length && !isWhitespace(raw[tokenEnd]!)) tokenEnd += 1

    const colon = raw.indexOf(':', index)
    if (colon > index && colon < tokenEnd) {
      const key = raw.slice(index, colon).toLowerCase()
      if (isFilterKey(key)) {
        index = colon + 1
        const value = (raw[index] === '"' ? readQuoted() : readUnquoted()).trim()
        if (value) filters.push({ key, value, start: tokenStart, end: index })
        continue
      }
    }

    const token = readUnquoted()
    if (token) keywords.push(token)
  }

  return { filters, keywords }
}

export function isChatSearchQueryActive(parsed: ParsedChatSearchQuery) {
  return parsed.filters.length > 0 || parsed.keywords.length > 0
}

/** The word under the cursor, keeping a quoted filter value in one piece. */
export function getChatSearchTokenAtCursor(query: string, cursor: number): ChatSearchToken {
  const clamped = Math.max(0, Math.min(cursor, query.length))
  let quoted = false
  for (let index = 0; index < clamped; index += 1) {
    if (query[index] === '"') quoted = !quoted
  }

  let start = clamped
  if (quoted) {
    while (start > 0 && query[start - 1] !== '"') start -= 1
    if (start > 0) start -= 1
  }
  while (start > 0 && !isWhitespace(query[start - 1]!)) start -= 1

  let end = start
  quoted = false
  while (end < query.length) {
    const char = query[end]!
    if (char === '"') quoted = !quoted
    else if (!quoted && isWhitespace(char)) break
    end += 1
  }

  return { start, end, text: query.slice(start, end) }
}

/** Swaps the token for `insert`. A finished filter gets a trailing space so it turns into a chip. */
export function replaceChatSearchToken(query: string, token: ChatSearchToken, insert: string) {
  const spacer = insert.endsWith(':') ? '' : ' '
  const trailing = query.slice(token.end).replace(/^\s*/, '')
  return {
    query: `${query.slice(0, token.start)}${insert}${spacer}${trailing}`,
    cursor: token.start + insert.length + spacer.length,
  }
}

function isIncompleteQuotedFilter(text: string, filter: ParsedFilter) {
  const raw = text.slice(filter.start, filter.end)
  const valuePart = raw.slice(raw.indexOf(':') + 1)
  return valuePart.startsWith('"') && !valuePart.slice(1).includes('"')
}

/**
 * Pulls finished filters out of typed text so they can become chips. A filter
 * counts as finished once something (even a space) follows it.
 */
export function splitCommittedSearchQuery(text: string): { filters: ChatSearchFilter[]; remainder: string } {
  const parsed = parseChatSearchQuery(text)
  if (parsed.filters.length === 0) return { filters: [], remainder: text }

  const endsWithSpace = text.length > 0 && isWhitespace(text[text.length - 1]!)
  const committed = parsed.filters.filter((filter) => {
    if (isIncompleteQuotedFilter(text, filter)) return false
    const atEnd = text.slice(filter.end).trim() === ''
    return !atEnd || endsWithSpace
  })
  if (committed.length === 0) return { filters: [], remainder: text }

  let remainder = text
  for (let index = committed.length - 1; index >= 0; index -= 1) {
    const filter = committed[index]!
    remainder = `${remainder.slice(0, filter.start)}${remainder.slice(filter.end)}`
  }
  remainder = remainder.replace(/\s{2,}/g, ' ').replace(/^\s+/, '')
  if (endsWithSpace) remainder = remainder.replace(/\s+$/, '')

  return { filters: committed.map(({ key, value }) => ({ key, value })), remainder }
}

export function serializeChatSearchQuery(filters: ChatSearchFilter[], remainder: string) {
  const filterText = filters
    .map((filter) => `${filter.key}:${/\s/.test(filter.value) ? `"${filter.value}"` : filter.value}`)
    .join(' ')
  if (!filterText) return remainder
  const rest = remainder.replace(/^\s+/, '')
  return rest ? `${filterText} ${rest}` : filterText
}

export function isAllChannelsSearchValue(value: string) {
  return value.trim().replace(/^#/, '') === '*'
}

export function resolveChannelSearchLogin(value: string, channels: ChatSearchChannel[]) {
  if (isAllChannelsSearchValue(value)) return ''
  const normalized = normalizeChannelLogin(value)
  if (!normalized) return ''
  const match =
    channels.find((channel) => channel.login === normalized) ??
    channels.find((channel) => channel.displayName.trim().toLowerCase() === normalized)
  return match?.login ?? ''
}

/** Channels to search. With no `in:` filter (or `in:*`) that's every channel. */
export function resolveSearchChannelLogins(parsed: ParsedChatSearchQuery, channels: ChatSearchChannel[]) {
  const inFilters = parsed.filters.filter((filter) => filter.key === 'in')
  if (inFilters.length === 0 || inFilters.some((filter) => isAllChannelsSearchValue(filter.value))) {
    return channels.map((channel) => channel.login)
  }
  const resolved = new Set<string>()
  for (const filter of inFilters) {
    const login = resolveChannelSearchLogin(filter.value, channels)
    if (login) resolved.add(login)
  }
  return [...resolved]
}

function matchesFrom(row: ChatMessageRow, value: string) {
  const needle = value.trim().replace(/^@/, '').toLowerCase()
  if (!needle) return false
  return row.message.userName.toLowerCase() === needle || row.message.displayName.toLowerCase() === needle
}

function matchesRole(row: ChatMessageRow, value: string) {
  const { flags } = row.message
  switch (value.trim().toLowerCase()) {
    case 'mod':
    case 'moderator':
      return flags.isModerator
    case 'vip':
      return flags.isVip
    case 'sub':
    case 'subscriber':
      return flags.isSubscriber
    case 'broadcaster':
    case 'streamer':
      return flags.isBroadcaster
    default:
      return false
  }
}

function matchesHas(row: ChatMessageRow, value: string) {
  const { message, tokens } = row
  // Rows built in the background have no tokens yet; fall back to the raw message.
  const tokenized = !row.unprepared
  switch (value.trim().toLowerCase()) {
    case 'link':
    case 'links':
    case 'url':
      return tokenized ? tokens.some((token) => token.kind === 'link') : URL_PATTERN.test(message.text)
    case 'emote':
    case 'emotes':
      return tokenized ? tokens.some((token) => token.kind === 'emote') : message.emotes.length > 0
    case 'gif':
    case 'gifs':
      return (message.gifs?.length ?? 0) > 0
    case 'mention':
    case 'mentions':
      return tokenized ? tokens.some((token) => token.kind === 'mention') : MENTION_PATTERN.test(message.text)
    default:
      return false
  }
}

function matchesFilters(row: ChatMessageRow, parsed: ParsedChatSearchQuery) {
  const from = parsed.filters.filter((filter) => filter.key === 'from')
  if (from.length > 0 && !from.some((filter) => matchesFrom(row, filter.value))) return false
  const role = parsed.filters.filter((filter) => filter.key === 'role')
  if (role.length > 0 && !role.some((filter) => matchesRole(row, filter.value))) return false
  return parsed.filters.every((filter) => filter.key !== 'has' || matchesHas(row, filter.value))
}

/** Matches any keyword, for highlighting results. Null without keywords. */
export function keywordHighlightPattern(parsed: ParsedChatSearchQuery): RegExp | null {
  const keywords = parsed.keywords.filter(Boolean)
  if (keywords.length === 0) return null
  // Longest first, so "pog" doesn't win over "pogchamp".
  const alternatives = [...keywords].sort((a, b) => b.length - a.length).map(escapeRegExp)
  return new RegExp(`(${alternatives.join('|')})`, 'gi')
}

export type ChatSearchOptions = {
  includeDeleted: boolean
  /** Login to nickname; keywords match nicknames too. */
  nicknames: ReadonlyMap<string, string>
  /** Users left out of results, e.g. blocked ones. */
  isHiddenUser?: ((userId: string | null, login: string) => boolean) | null
}

export function matchChatSearchRow(row: ChatMessageRow, parsed: ParsedChatSearchQuery, options: ChatSearchOptions) {
  if (!options.includeDeleted && row.deleted) return false
  if (options.isHiddenUser?.(row.message.userId, row.message.userName)) return false
  if (!matchesFilters(row, parsed)) return false
  if (parsed.keywords.length === 0) return true

  const { message } = row
  const text = message.text.toLowerCase()
  const userName = message.userName.toLowerCase()
  const displayName = message.displayName.toLowerCase()
  const nickname = options.nicknames.get(userName)?.toLowerCase() ?? ''
  return parsed.keywords.every((keyword) => {
    const needle = keyword.toLowerCase()
    return (
      text.includes(needle) || displayName.includes(needle) || userName.includes(needle) || nickname.includes(needle)
    )
  })
}

/** Matching messages across channels, newest first. `rowsByChannel` holds each channel's rows, newest first. */
export function searchChatRows(
  rowsByChannel: readonly { channel: string; rows: readonly ChatRow[] }[],
  parsed: ParsedChatSearchQuery,
  options: ChatSearchOptions
): ChatSearchResult[] {
  if (!isChatSearchQueryActive(parsed)) return []
  const results: ChatSearchResult[] = []
  for (const { channel, rows } of rowsByChannel) {
    for (const row of rows) {
      if (row.kind === 'chat' && matchChatSearchRow(row, parsed, options)) results.push({ row, channel })
    }
  }
  if (rowsByChannel.length > 1) {
    // ISO strings sort as plain strings; localeCompare is slow on Hermes.
    results.sort((left, right) => {
      const a = left.row.message.receivedAt
      const b = right.row.message.receivedAt
      if (a !== b) return a < b ? 1 : -1
      return right.row.seq - left.row.seq
    })
  }
  return results
}

/** People who spoke in these channels, most recent first, for `from:` suggestions. */
export function collectRecentSearchUsers(
  rowsByChannel: readonly { rows: readonly ChatRow[] }[],
  isHiddenUser?: ChatSearchOptions['isHiddenUser']
): ChatSearchUser[] {
  const seen = new Set<string>()
  const users: { user: ChatSearchUser; at: string }[] = []
  for (const { rows } of rowsByChannel) {
    for (const row of rows) {
      if (row.kind !== 'chat') continue
      const key = row.message.userName.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      if (isHiddenUser?.(row.message.userId, key)) continue
      users.push({
        user: { userName: row.message.userName, displayName: row.message.displayName },
        at: row.message.receivedAt,
      })
    }
  }
  if (rowsByChannel.length > 1) users.sort((a, b) => (a.at === b.at ? 0 : a.at < b.at ? 1 : -1))
  return users.map((entry) => entry.user)
}

function filterSuggestions(): ChatSearchSuggestion[] {
  return CHAT_SEARCH_FILTER_KEYS.map((key) => ({
    kind: 'filter',
    id: `filter:${key}`,
    insert: `${key}:`,
    key,
    description: FILTER_DESCRIPTIONS[key],
  }))
}

/**
 * Suggestions for the word being typed: filter names, then values once a
 * filter's colon is in. With nothing typed it offers the filter names, so
 * they're a tap away on a phone keyboard.
 */
export function getChatSearchSuggestions({
  token,
  channels,
  users,
}: {
  token: ChatSearchToken
  channels: ChatSearchChannel[]
  users: ChatSearchUser[]
}): ChatSearchSuggestion[] {
  const text = token.text
  const colon = text.indexOf(':')

  if (colon < 0) {
    const needle = text.toLowerCase()
    return filterSuggestions().filter((suggestion) => suggestion.insert.startsWith(needle))
  }

  const key = text.slice(0, colon).toLowerCase()
  const value = text
    .slice(colon + 1)
    .replace(/^@/, '')
    .replace(/^"/, '')
    .replace(/"$/, '')
  const needle = value.toLowerCase()
  const startsWith = (...candidates: string[]) =>
    !needle || candidates.some((candidate) => candidate.toLowerCase().startsWith(needle))

  switch (key) {
    case 'in': {
      const suggestions: ChatSearchSuggestion[] = []
      if (!needle || '*'.startsWith(needle)) suggestions.push({ kind: 'channel', id: 'in:*', insert: 'in:*', channel: null })
      for (const channel of channels) {
        if (suggestions.length >= MAX_VALUE_SUGGESTIONS) break
        if (startsWith(channel.login, channel.displayName)) {
          suggestions.push({ kind: 'channel', id: `in:${channel.login}`, insert: `in:${channel.login}`, channel })
        }
      }
      return suggestions
    }
    case 'from':
      return users
        .filter((user) => startsWith(user.userName, user.displayName))
        .slice(0, MAX_VALUE_SUGGESTIONS)
        .map((user) => ({
          kind: 'user',
          id: `from:${user.userName.toLowerCase()}`,
          insert: `from:${user.userName}`,
          user,
        }))
    case 'role':
    case 'has':
      return (key === 'role' ? ROLE_VALUES : HAS_VALUES)
        .filter((option) => startsWith(option.value, option.label))
        .map((option) => ({
          kind: 'value',
          id: `${key}:${option.value}`,
          insert: `${key}:${option.value}`,
          label: option.label,
        }))
    default:
      return []
  }
}

/** How a committed filter reads on its chip: names instead of logins where we know them. */
export function describeChatSearchFilter(filter: ChatSearchFilter, channels: ChatSearchChannel[]) {
  if (filter.key === 'in') {
    if (isAllChannelsSearchValue(filter.value)) return 'All channels'
    const login = resolveChannelSearchLogin(filter.value, channels)
    return channels.find((channel) => channel.login === login)?.displayName ?? filter.value
  }
  if (filter.key === 'role' || filter.key === 'has') {
    const options = filter.key === 'role' ? ROLE_VALUES : HAS_VALUES
    const value = filter.value.toLowerCase()
    return options.find((option) => option.value === value)?.label ?? filter.value
  }
  return filter.value.replace(/^@/, '')
}
