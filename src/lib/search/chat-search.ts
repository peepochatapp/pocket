import type { ChatMessageRow, ChatNoticeRow, ChatRow } from '@/lib/chat/chat-store'
import type { TwitchSystemMessage, TwitchSystemModActionKind } from '@/lib/twitch/twitch-chat'
import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'

export const CHAT_SEARCH_FILTER_KEYS = ['in', 'from', 'role', 'has'] as const

export const CHAT_SEARCH_NEGATION_PREFIX = '!'

export type ChatSearchFilterKey = (typeof CHAT_SEARCH_FILTER_KEYS)[number]

export type ChatSearchFilter = {
  key: ChatSearchFilterKey
  value: string
  negated: boolean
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

type SuggestionBase = { id: string; insert: string; negated: boolean }

export type ChatSearchSuggestion =
  | (SuggestionBase & { kind: 'filter'; key: ChatSearchFilterKey; description: string })
  | (SuggestionBase & { kind: 'channel'; channel: ChatSearchChannel | null })
  | (SuggestionBase & { kind: 'user'; user: ChatSearchUser })
  | (SuggestionBase & { kind: 'value'; key: 'role' | 'has'; value: string; label: string })

export type ChatSearchRow = ChatMessageRow | ChatNoticeRow

export type ChatSearchResult = {
  row: ChatSearchRow
  channel: string
}

export const FILTER_DESCRIPTIONS: Record<ChatSearchFilterKey, string> = {
  in: 'Search a channel',
  from: 'Messages from a user',
  role: 'Filter by badge role',
  has: 'Messages containing something',
}

export const NEGATED_FILTER_DESCRIPTIONS: Record<ChatSearchFilterKey, string> = {
  in: 'Exclude a channel',
  from: 'Exclude messages from a user',
  role: 'Exclude a badge role',
  has: 'Exclude messages containing something',
}

export type ChatSearchRole = 'moderator' | 'vip' | 'subscriber' | 'broadcaster'

export type ChatSearchOption = { value: string; label: string; description: string }

export const ROLE_OPTIONS: readonly (ChatSearchOption & { role: ChatSearchRole })[] = [
  { value: 'mod', role: 'moderator', label: 'Mods', description: 'Moderators' },
  { value: 'vip', role: 'vip', label: 'VIPs', description: 'VIPs' },
  { value: 'subscriber', role: 'subscriber', label: 'Subs', description: 'Subscribers' },
  { value: 'broadcaster', role: 'broadcaster', label: 'Broadcaster', description: 'Broadcaster' },
]

export type ChatSearchHasCategory = 'content' | 'type'

type HasDefinition = ChatSearchOption & {
  aliases: readonly string[]
  category: ChatSearchHasCategory
  matchChat: (row: ChatMessageRow) => boolean
  matchNotice: (message: TwitchSystemMessage, row: ChatNoticeRow) => boolean
}

const URL_PATTERN = /(?:https?:\/\/|www\.)\S+/i
const MENTION_PATTERN = /(?:^|\s)@[A-Za-z0-9_]{1,25}/
const MAX_VALUE_SUGGESTIONS = 12

const GIFT_SUB_MSG_IDS: ReadonlySet<string> = new Set([
  'subgift',
  'submysterygift',
  'anonsubgift',
  'anonsubmysterygift',
])

const UPGRADE_SUB_MSG_IDS: ReadonlySet<string> = new Set([
  'giftpaidupgrade',
  'anongiftpaidupgrade',
  'primepaidupgrade',
])

const BAN_KINDS: ReadonlySet<TwitchSystemModActionKind> = new Set(['ban', 'anonymous_ban'])
const TIMEOUT_KINDS: ReadonlySet<TwitchSystemModActionKind> = new Set([
  'timeout',
  'anonymous_timeout',
])

function never() {
  return false
}

function msgIdIn(message: TwitchSystemMessage, ids: ReadonlySet<string>) {
  return message.msgId !== null && ids.has(message.msgId.toLowerCase())
}

function modActionIn(message: TwitchSystemMessage, kinds: ReadonlySet<TwitchSystemModActionKind>) {
  return (
    message.event === 'mod_action' &&
    message.modActionKind !== null &&
    kinds.has(message.modActionKind)
  )
}

function isChannelEvent(message: TwitchSystemMessage) {
  switch (message.event) {
    case 'subscription':
    case 'raid':
    case 'announcement':
      return true
    case 'status':
      return message.msgId !== null
    default:
      return false
  }
}

function isNotice(message: TwitchSystemMessage) {
  switch (message.event) {
    case 'notice':
    case 'connection':
      return true
    case 'status':
      return message.msgId === null
    default:
      return false
  }
}

function hasToken(row: ChatMessageRow | ChatNoticeRow, kind: 'link' | 'emote' | 'mention') {
  return row.tokens.some((token) => token.kind === kind)
}

const HAS_DEFINITIONS: readonly HasDefinition[] = [
  {
    value: 'link',
    aliases: ['links', 'url', 'urls'],
    label: 'Links',
    description: 'Contains a link',
    category: 'content',
    matchChat: (row) =>
      row.unprepared ? URL_PATTERN.test(row.message.text) : hasToken(row, 'link'),
    matchNotice: (message, row) =>
      row.unprepared ? URL_PATTERN.test(message.details ?? '') : hasToken(row, 'link'),
  },
  {
    value: 'emote',
    aliases: ['emotes'],
    label: 'Emotes',
    description: 'Contains an emote',
    category: 'content',
    matchChat: (row) => (row.unprepared ? row.message.emotes.length > 0 : hasToken(row, 'emote')),
    matchNotice: (message, row) =>
      row.unprepared ? (message.detailsEmotes?.length ?? 0) > 0 : hasToken(row, 'emote'),
  },
  {
    value: 'gif',
    aliases: ['gifs'],
    label: 'GIFs',
    description: 'Contains a GIF',
    category: 'content',
    matchChat: (row) => (row.message.gifs?.length ?? 0) > 0,
    matchNotice: never,
  },
  {
    value: 'mention',
    aliases: ['mentions'],
    label: 'Mentions',
    description: 'Contains an @mention',
    category: 'content',
    matchChat: (row) =>
      row.unprepared ? MENTION_PATTERN.test(row.message.text) : hasToken(row, 'mention'),
    matchNotice: (message, row) =>
      row.unprepared ? MENTION_PATTERN.test(message.details ?? '') : hasToken(row, 'mention'),
  },
  {
    value: 'reply',
    aliases: ['replies'],
    label: 'Replies',
    description: 'Is a reply',
    category: 'content',
    matchChat: (row) => row.message.reply !== null,
    matchNotice: never,
  },
  {
    value: 'bits',
    aliases: ['bit', 'cheer', 'cheers'],
    label: 'Cheers',
    description: 'Contains a cheer',
    category: 'content',
    matchChat: (row) => (row.message.bits ?? 0) > 0,
    matchNotice: never,
  },
  {
    value: 'first',
    aliases: ['firstmessage'],
    label: 'First messages',
    description: 'First-time chatter',
    category: 'content',
    matchChat: (row) => row.message.flags.isFirst,
    matchNotice: never,
  },
  {
    value: 'chat',
    aliases: ['message', 'messages'],
    label: 'Chat messages',
    description: 'Regular chat messages',
    category: 'type',
    matchChat: () => true,
    matchNotice: never,
  },
  {
    value: 'event',
    aliases: ['events'],
    label: 'Events',
    description: 'Any channel event',
    category: 'type',
    matchChat: never,
    matchNotice: isChannelEvent,
  },
  {
    value: 'sub',
    aliases: ['subs', 'subscription', 'subscriptions'],
    label: 'Subs',
    description: 'Any subscription event',
    category: 'type',
    matchChat: never,
    matchNotice: (message) => message.event === 'subscription',
  },
  {
    value: 'newsub',
    aliases: ['newsubs'],
    label: 'New subs',
    description: 'New subscriptions',
    category: 'type',
    matchChat: never,
    matchNotice: (message) => message.msgId?.toLowerCase() === 'sub',
  },
  {
    value: 'resub',
    aliases: ['resubs'],
    label: 'Resubs',
    description: 'Resubscriptions',
    category: 'type',
    matchChat: never,
    matchNotice: (message) => message.msgId?.toLowerCase() === 'resub',
  },
  {
    value: 'gift',
    aliases: ['gifts', 'subgift', 'subgifts'],
    label: 'Gift subs',
    description: 'Gifted subscriptions',
    category: 'type',
    matchChat: never,
    matchNotice: (message) => msgIdIn(message, GIFT_SUB_MSG_IDS),
  },
  {
    value: 'upgrade',
    aliases: ['upgrades'],
    label: 'Sub upgrades',
    description: 'Subscription upgrades',
    category: 'type',
    matchChat: never,
    matchNotice: (message) => msgIdIn(message, UPGRADE_SUB_MSG_IDS),
  },
  {
    value: 'raid',
    aliases: ['raids'],
    label: 'Raids',
    description: 'Raids',
    category: 'type',
    matchChat: never,
    matchNotice: (message) => message.event === 'raid',
  },
  {
    value: 'announcement',
    aliases: ['announcements'],
    label: 'Announcements',
    description: 'Announcements',
    category: 'type',
    matchChat: never,
    matchNotice: (message) => message.event === 'announcement',
  },
  {
    value: 'notice',
    aliases: ['notices'],
    label: 'Notices',
    description: 'Chat notices and status messages',
    category: 'type',
    matchChat: never,
    matchNotice: isNotice,
  },
  {
    value: 'modaction',
    aliases: ['modactions', 'mod_action', 'moderation'],
    label: 'Mod actions',
    description: 'Moderation actions',
    category: 'type',
    matchChat: never,
    matchNotice: (message) => message.event === 'mod_action',
  },
  {
    value: 'ban',
    aliases: ['bans'],
    label: 'Bans',
    description: 'Bans',
    category: 'type',
    matchChat: never,
    matchNotice: (message) => modActionIn(message, BAN_KINDS),
  },
  {
    value: 'timeout',
    aliases: ['timeouts'],
    label: 'Timeouts',
    description: 'Timeouts',
    category: 'type',
    matchChat: never,
    matchNotice: (message) => modActionIn(message, TIMEOUT_KINDS),
  },
]

const HAS_BY_VALUE: ReadonlyMap<string, HasDefinition> = new Map(
  HAS_DEFINITIONS.flatMap((definition) =>
    [definition.value, ...definition.aliases].map((value) => [value, definition] as const),
  ),
)

export const HAS_OPTIONS: Record<ChatSearchHasCategory, readonly ChatSearchOption[]> = {
  content: HAS_DEFINITIONS.filter((definition) => definition.category === 'content'),
  type: HAS_DEFINITIONS.filter((definition) => definition.category === 'type'),
}

function resolveHas(value: string) {
  return HAS_BY_VALUE.get(value.trim().toLowerCase()) ?? null
}

export function resolveHasOption(value: string): ChatSearchOption | null {
  return resolveHas(value)
}

const ROLE_ALIASES: Record<ChatSearchRole, readonly string[]> = {
  moderator: ['mod', 'mods', 'moderator', 'moderators'],
  vip: ['vip', 'vips'],
  subscriber: ['sub', 'subs', 'subscriber', 'subscribers'],
  broadcaster: ['broadcaster', 'streamer'],
}

const ROLE_BY_ALIAS: ReadonlyMap<string, ChatSearchRole> = new Map(
  (Object.keys(ROLE_ALIASES) as ChatSearchRole[]).flatMap((role) =>
    ROLE_ALIASES[role].map((alias) => [alias, role] as const),
  ),
)

export function resolveChatSearchRole(value: string): ChatSearchRole | null {
  return ROLE_BY_ALIAS.get(value.trim().toLowerCase()) ?? null
}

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

    const negated = raw.startsWith(CHAT_SEARCH_NEGATION_PREFIX, index)
    const keyStart = negated ? index + CHAT_SEARCH_NEGATION_PREFIX.length : index
    const colon = raw.indexOf(':', keyStart)
    if (colon > keyStart && colon < tokenEnd) {
      const key = raw.slice(keyStart, colon).toLowerCase()
      if (isFilterKey(key)) {
        index = colon + 1
        const value = (raw[index] === '"' ? readQuoted() : readUnquoted()).trim()
        if (value) filters.push({ key, value, negated, start: tokenStart, end: index })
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

export function replaceChatSearchToken(query: string, token: ChatSearchToken, insert: string) {
  const open = insert.endsWith(':')
  const trailing = query.slice(token.end).replace(/^\s*/, '')
  const separator = open && !trailing ? '' : ' '
  return {
    query: `${query.slice(0, token.start)}${insert}${separator}${trailing}`,
    cursor: token.start + insert.length + (open ? 0 : separator.length),
  }
}

function isIncompleteQuotedFilter(text: string, filter: ParsedFilter) {
  const raw = text.slice(filter.start, filter.end)
  const valuePart = raw.slice(raw.indexOf(':') + 1)
  return valuePart.startsWith('"') && !valuePart.slice(1).includes('"')
}

export function splitCommittedSearchQuery(
  text: string,
  cursor: number = text.length,
): {
  filters: ChatSearchFilter[]
  remainder: string
} {
  const parsed = parseChatSearchQuery(text)
  if (parsed.filters.length === 0) return { filters: [], remainder: text }

  const endsWithSpace = text.length > 0 && isWhitespace(text[text.length - 1]!)
  const committed = parsed.filters.filter((filter) => {
    if (isIncompleteQuotedFilter(text, filter)) return false
    if (cursor >= filter.start && cursor <= filter.end) return false
    const atEnd = text.slice(filter.end).trim() === ''
    return !atEnd || endsWithSpace
  })
  if (committed.length === 0) return { filters: [], remainder: text }

  let remainder = text
  for (let index = committed.length - 1; index >= 0; index -= 1) {
    const filter = committed[index]!
    const before = remainder.slice(0, filter.start).replace(/\s+$/, '')
    const after = remainder.slice(filter.end).replace(/^\s+/, '')
    remainder = before && after ? `${before} ${after}` : `${before}${after}`
  }
  remainder = remainder.replace(/^\s+/, '')
  if (endsWithSpace) remainder = remainder.trim() ? `${remainder.trimEnd()} ` : ''

  return {
    filters: committed.map(({ key, value, negated }) => ({ key, value, negated })),
    remainder,
  }
}

export function formatChatSearchFilter(filter: ChatSearchFilter) {
  const value = /\s/.test(filter.value) ? `"${filter.value}"` : filter.value
  return `${filter.negated ? CHAT_SEARCH_NEGATION_PREFIX : ''}${filter.key}:${value}`
}

export function serializeChatSearchQuery(filters: ChatSearchFilter[], remainder: string) {
  const filterText = filters.map(formatChatSearchFilter).join(' ')
  if (!filterText) return remainder
  const rest = remainder.replace(/^\s+/, '')
  return rest ? `${filterText} ${rest}` : filterText
}

function filterIdentity(filter: ChatSearchFilter) {
  let value = filter.value.trim().toLowerCase()
  if (filter.key === 'in') value = isAllChannelsSearchValue(value) ? '*' : value.replace(/^#/, '')
  else if (filter.key === 'from') value = value.replace(/^@/, '')
  else if (filter.key === 'role') value = resolveChatSearchRole(value) ?? value
  else value = resolveHas(value)?.value ?? value
  return `${filter.key}:${value}`
}

export function sameChatSearchFilter(left: ChatSearchFilter, right: ChatSearchFilter) {
  return filterIdentity(left) === filterIdentity(right)
}

export function mergeChatSearchFilters(current: ChatSearchFilter[], added: ChatSearchFilter[]) {
  let next = current
  for (const filter of added) {
    const index = next.findIndex((existing) => sameChatSearchFilter(existing, filter))
    if (index === -1) {
      next = [...next, filter]
    } else if (next[index]!.negated !== filter.negated) {
      next = next.map((existing, i) => (i === index ? filter : existing))
    }
  }
  return next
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

export function resolveSearchChannelLogins(
  parsed: ParsedChatSearchQuery,
  channels: ChatSearchChannel[],
) {
  const include: ParsedFilter[] = []
  const exclude: ParsedFilter[] = []
  for (const filter of parsed.filters) {
    if (filter.key !== 'in') continue
    ;(filter.negated ? exclude : include).push(filter)
  }

  let logins: string[]
  if (include.length === 0 || include.some((filter) => isAllChannelsSearchValue(filter.value))) {
    logins = channels.map((channel) => channel.login)
  } else {
    const resolved = new Set<string>()
    for (const filter of include) {
      const login = resolveChannelSearchLogin(filter.value, channels)
      if (login) resolved.add(login)
    }
    logins = [...resolved]
  }

  if (exclude.length === 0) return logins
  const excluded = new Set<string>()
  for (const filter of exclude) {
    if (isAllChannelsSearchValue(filter.value)) return []
    const login =
      resolveChannelSearchLogin(filter.value, channels) || normalizeChannelLogin(filter.value)
    if (login) excluded.add(login)
  }
  return logins.filter((login) => !excluded.has(login))
}

type CompiledQuery = {
  unsatisfiable: boolean
  includeFrom: string[]
  excludeFrom: string[]
  includeRoles: ChatSearchRole[]
  excludeRoles: ChatSearchRole[]
  includeTypes: HasDefinition[]
  excludeTypes: HasDefinition[]
  includeContent: HasDefinition[]
  excludeContent: HasDefinition[]
  keywords: string[]
}

const compiledQueries = new WeakMap<ParsedChatSearchQuery, CompiledQuery>()

function compileQuery(parsed: ParsedChatSearchQuery): CompiledQuery {
  const cached = compiledQueries.get(parsed)
  if (cached) return cached

  const compiled: CompiledQuery = {
    unsatisfiable: false,
    includeFrom: [],
    excludeFrom: [],
    includeRoles: [],
    excludeRoles: [],
    includeTypes: [],
    excludeTypes: [],
    includeContent: [],
    excludeContent: [],
    keywords: parsed.keywords.filter(Boolean).map((keyword) => keyword.toLowerCase()),
  }
  let includeFromCount = 0
  let includeRoleCount = 0

  for (const filter of parsed.filters) {
    switch (filter.key) {
      case 'in':
        break
      case 'from': {
        if (!filter.negated) includeFromCount += 1
        const needle = filter.value.trim().replace(/^@/, '').toLowerCase()
        if (needle) (filter.negated ? compiled.excludeFrom : compiled.includeFrom).push(needle)
        break
      }
      case 'role': {
        if (!filter.negated) includeRoleCount += 1
        const role = resolveChatSearchRole(filter.value)
        if (role) (filter.negated ? compiled.excludeRoles : compiled.includeRoles).push(role)
        break
      }
      case 'has': {
        const definition = resolveHas(filter.value)
        if (!definition) {
          if (!filter.negated) compiled.unsatisfiable = true
          break
        }
        const type = definition.category === 'type'
        const target = filter.negated
          ? type
            ? compiled.excludeTypes
            : compiled.excludeContent
          : type
            ? compiled.includeTypes
            : compiled.includeContent
        target.push(definition)
        break
      }
    }
  }

  if (
    (includeFromCount > 0 && compiled.includeFrom.length === 0) ||
    (includeRoleCount > 0 && compiled.includeRoles.length === 0)
  ) {
    compiled.unsatisfiable = true
  }

  compiledQueries.set(parsed, compiled)
  return compiled
}

function userMatches(user: { userName: string; displayName: string } | null, needle: string) {
  return (
    user !== null &&
    (user.userName.toLowerCase() === needle || user.displayName.toLowerCase() === needle)
  )
}

function rowMatchesFrom(row: ChatSearchRow, needle: string) {
  if (row.kind === 'chat') return userMatches(row.message, needle)
  return userMatches(row.message.actor, needle) || userMatches(row.message.target, needle)
}

function rowHasRole(row: ChatSearchRow, role: ChatSearchRole) {
  if (row.kind === 'chat') {
    const { flags } = row.message
    switch (role) {
      case 'moderator':
        return flags.isModerator
      case 'vip':
        return flags.isVip
      case 'subscriber':
        return flags.isSubscriber
      case 'broadcaster':
        return flags.isBroadcaster
    }
  }
  const sets = row.message.badges.map((badge) => badge.set)
  switch (role) {
    case 'moderator':
      return sets.includes('moderator')
    case 'vip':
      return sets.includes('vip')
    case 'subscriber':
      return sets.includes('subscriber') || sets.includes('founder')
    case 'broadcaster':
      return sets.includes('broadcaster')
  }
}

function rowMatchesHas(row: ChatSearchRow, definition: HasDefinition) {
  return row.kind === 'chat' ? definition.matchChat(row) : definition.matchNotice(row.message, row)
}

function rowMatchesFilters(row: ChatSearchRow, query: CompiledQuery) {
  if (query.unsatisfiable) return false

  if (query.includeTypes.length > 0) {
    if (!query.includeTypes.some((definition) => rowMatchesHas(row, definition))) return false
  } else if (
    row.kind !== 'chat' &&
    !query.excludeTypes.some((definition) => definition.value === 'chat')
  ) {
    return false
  }
  if (query.excludeTypes.some((definition) => rowMatchesHas(row, definition))) return false

  if (
    query.includeFrom.length > 0 &&
    !query.includeFrom.some((needle) => rowMatchesFrom(row, needle))
  ) {
    return false
  }
  if (query.excludeFrom.some((needle) => rowMatchesFrom(row, needle))) return false

  if (query.includeRoles.length > 0 && !query.includeRoles.some((role) => rowHasRole(row, role))) {
    return false
  }
  if (query.excludeRoles.some((role) => rowHasRole(row, role))) return false

  if (!query.includeContent.every((definition) => rowMatchesHas(row, definition))) return false
  return !query.excludeContent.some((definition) => rowMatchesHas(row, definition))
}

export function keywordHighlightPattern(parsed: ParsedChatSearchQuery): RegExp | null {
  const keywords = parsed.keywords.filter(Boolean)
  if (keywords.length === 0) return null
  const alternatives = [...keywords].sort((a, b) => b.length - a.length).map(escapeRegExp)
  return new RegExp(`(${alternatives.join('|')})`, 'gi')
}

export type ChatSearchOptions = {
  includeDeleted: boolean
  nicknames: ReadonlyMap<string, string>
  isHiddenUser?: ((userId: string | null, login: string) => boolean) | null
}

function haystackMatches(haystacks: string[], keywords: string[]) {
  return keywords.every((needle) => haystacks.some((haystack) => haystack.includes(needle)))
}

function noticeHaystacks(message: TwitchSystemMessage, nicknames: ReadonlyMap<string, string>) {
  const haystacks = [message.text, message.headline, message.details ?? '']
  for (const user of [message.actor, message.target]) {
    if (!user) continue
    haystacks.push(user.userName, user.displayName)
    const nickname = nicknames.get(user.userName.toLowerCase())
    if (nickname) haystacks.push(nickname)
  }
  return haystacks.map((haystack) => haystack.toLowerCase())
}

export function matchChatSearchRow(
  row: ChatRow,
  parsed: ParsedChatSearchQuery,
  options: ChatSearchOptions,
): row is ChatSearchRow {
  if (row.kind === 'automod') return false
  if (row.kind === 'chat') {
    if (!options.includeDeleted && row.deleted) return false
    if (options.isHiddenUser?.(row.message.userId, row.message.userName)) return false
  } else {
    const actor = row.message.actor
    if (actor && options.isHiddenUser?.(actor.userId, actor.userName)) return false
  }

  const query = compileQuery(parsed)
  if (!rowMatchesFilters(row, query)) return false
  if (query.keywords.length === 0) return true

  if (row.kind === 'notice') {
    return haystackMatches(noticeHaystacks(row.message, options.nicknames), query.keywords)
  }
  const { message } = row
  const userName = message.userName.toLowerCase()
  return haystackMatches(
    [
      message.text.toLowerCase(),
      message.displayName.toLowerCase(),
      userName,
      options.nicknames.get(userName)?.toLowerCase() ?? '',
    ],
    query.keywords,
  )
}

export function searchChatRows(
  rowsByChannel: readonly { channel: string; rows: readonly ChatRow[] }[],
  parsed: ParsedChatSearchQuery,
  options: ChatSearchOptions,
): ChatSearchResult[] {
  if (!isChatSearchQueryActive(parsed)) return []
  const results: ChatSearchResult[] = []
  for (const { channel, rows } of rowsByChannel) {
    for (const row of rows) {
      if (matchChatSearchRow(row, parsed, options)) results.push({ row, channel })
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

export function collectRecentSearchUsers(
  rowsByChannel: readonly { rows: readonly ChatRow[] }[],
  isHiddenUser?: ChatSearchOptions['isHiddenUser'],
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

function negate<T extends ChatSearchSuggestion>(suggestion: T, negated: boolean): T {
  if (!negated) return suggestion
  return {
    ...suggestion,
    id: `${CHAT_SEARCH_NEGATION_PREFIX}${suggestion.id}`,
    insert: `${CHAT_SEARCH_NEGATION_PREFIX}${suggestion.insert}`,
    negated: true,
  }
}

function valueSuggestions(
  key: string,
  value: string,
  negated: boolean,
  channels: ChatSearchChannel[],
  users: ChatSearchUser[],
): ChatSearchSuggestion[] {
  const needle = value.replace(/^@/, '').replace(/^"/, '').replace(/"$/, '').toLowerCase()
  const startsWith = (...candidates: string[]) =>
    !needle || candidates.some((candidate) => candidate.toLowerCase().startsWith(needle))

  switch (key) {
    case 'in': {
      const suggestions: ChatSearchSuggestion[] = []
      if (!negated && (!needle || '*'.startsWith(needle))) {
        suggestions.push({
          kind: 'channel',
          id: 'in:*',
          insert: 'in:*',
          channel: null,
          negated: false,
        })
      }
      for (const channel of channels) {
        if (suggestions.length >= MAX_VALUE_SUGGESTIONS) break
        if (startsWith(channel.login, channel.displayName)) {
          suggestions.push({
            kind: 'channel',
            id: `in:${channel.login}`,
            insert: `in:${channel.login}`,
            channel,
            negated: false,
          })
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
          negated: false,
        }))
    case 'role':
      return ROLE_OPTIONS.filter((option) =>
        startsWith(option.value, option.description, ...ROLE_ALIASES[option.role]),
      ).map((option) => ({
        kind: 'value',
        key: 'role',
        id: `role:${option.value}`,
        insert: `role:${option.value}`,
        value: option.value,
        label: option.description,
        negated: false,
      }))
    case 'has':
      return HAS_DEFINITIONS.filter((option) =>
        startsWith(option.value, option.label, ...option.aliases),
      ).map((option) => ({
        kind: 'value',
        key: 'has',
        id: `has:${option.value}`,
        insert: `has:${option.value}`,
        value: option.value,
        label: option.description,
        negated: false,
      }))
    default:
      return []
  }
}

export function getChatSearchSuggestions({
  token,
  channels,
  users,
}: {
  token: ChatSearchToken
  channels: ChatSearchChannel[]
  users: ChatSearchUser[]
}): ChatSearchSuggestion[] {
  const negated = token.text.startsWith(CHAT_SEARCH_NEGATION_PREFIX)
  const text = negated ? token.text.slice(CHAT_SEARCH_NEGATION_PREFIX.length) : token.text
  const colon = text.indexOf(':')

  if (colon >= 0) {
    return valueSuggestions(
      text.slice(0, colon).toLowerCase(),
      text.slice(colon + 1),
      negated,
      channels,
      users,
    ).map((suggestion) => negate(suggestion, negated))
  }

  if (!text && !negated) return []
  const needle = text.toLowerCase()
  return CHAT_SEARCH_FILTER_KEYS.filter((key) => key.startsWith(needle)).map((key) =>
    negate(
      {
        kind: 'filter',
        id: `filter:${key}`,
        insert: `${key}:`,
        key,
        description: (negated ? NEGATED_FILTER_DESCRIPTIONS : FILTER_DESCRIPTIONS)[key],
        negated: false,
      },
      negated,
    ),
  )
}

export function getChatSearchTokenFilterKey(token: ChatSearchToken) {
  const text = token.text.startsWith(CHAT_SEARCH_NEGATION_PREFIX)
    ? token.text.slice(CHAT_SEARCH_NEGATION_PREFIX.length)
    : token.text
  const colon = text.indexOf(':')
  if (colon < 0) return null
  const key = text.slice(0, colon).toLowerCase()
  return isFilterKey(key) ? key : null
}

export function describeChatSearchFilter(filter: ChatSearchFilter, channels: ChatSearchChannel[]) {
  switch (filter.key) {
    case 'in': {
      if (isAllChannelsSearchValue(filter.value)) return 'All channels'
      const login = resolveChannelSearchLogin(filter.value, channels)
      return channels.find((channel) => channel.login === login)?.displayName ?? filter.value
    }
    case 'from':
      return `@${filter.value.replace(/^@/, '')}`
    case 'role': {
      const role = resolveChatSearchRole(filter.value)
      return ROLE_OPTIONS.find((option) => option.role === role)?.label ?? filter.value
    }
    case 'has':
      return resolveHas(filter.value)?.label ?? filter.value
  }
}

export function describeChatSearchFilterForAccessibility(
  filter: ChatSearchFilter,
  channels: ChatSearchChannel[],
) {
  const label = describeChatSearchFilter(filter, channels)
  const lead = filter.negated ? 'Excluding' : 'Only'
  switch (filter.key) {
    case 'in':
      return `${lead} messages in ${label}`
    case 'from':
      return `${lead} messages from ${label}`
    case 'role':
      return `${lead} messages from ${label}`
    case 'has':
      return `${lead} ${label.toLowerCase()}`
  }
}
