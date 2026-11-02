import type { ChannelChatter } from '@/lib/chat/chat-store'
import type { EmoteCatalog, EmoteEntry, EmoteProvider } from '@/lib/emotes/emotes'

/** Same limits as Peepochat (and the 7TV extension it copies). */
export const SUGGESTION_LIMIT = 25
const MIN_COLON_QUERY = 2

export type TextRange = { start: number; end: number }

export type CursorWord = TextRange & { word: string }

/**
 * The run of non-space text the cursor is touching. A cursor sitting right
 * after a space has no word, so finished completions stop suggesting.
 */
export function getWordAtCursor(text: string, cursor: number): CursorWord | null {
  const position = Math.max(0, Math.min(cursor, text.length))
  if (position === 0 || /\s/.test(text.charAt(position - 1))) return null
  let start = position
  while (start > 0 && !/\s/.test(text.charAt(start - 1))) start -= 1
  let end = position
  while (end < text.length && !/\s/.test(text.charAt(end))) end += 1
  return { word: text.slice(start, end), start, end }
}

/** Replaces `range` with `insert` plus a trailing space and returns the new caret. */
export function replaceRange(
  text: string,
  range: TextRange,
  insert: string
): { value: string; caret: number } {
  const right = text.slice(range.end)
  const spacer = right.startsWith(' ') ? '' : ' '
  const value = `${text.slice(0, range.start)}${insert}${spacer}${right}`
  return { value, caret: range.start + insert.length + 1 }
}

// ---------- emotes ----------

export type EmoteSuggestion = EmoteEntry

const PROVIDER_ORDER: Record<EmoteProvider, number> = { twitch: 0, '7tv': 1, bttv: 2, ffz: 3 }

// Plain code unit order. localeCompare is far too slow on Hermes for thousands of codes.
function compareText(left: string, right: string) {
  return left < right ? -1 : left > right ? 1 : 0
}

const lowerCodes = new WeakMap<EmoteEntry, string>()

/** `entry.code` lowercased, worked out once per emote. */
export function lowerEmoteCode(entry: EmoteEntry): string {
  let lower = lowerCodes.get(entry)
  if (lower === undefined) {
    lower = entry.code.toLowerCase()
    lowerCodes.set(entry, lower)
  }
  return lower
}

type IndexedEmote = { emote: EmoteEntry; lower: string; rank: number }

/**
 * Every completable emote once (first one wins on a shared code), presorted
 * so a keystroke only has to walk or binary search it.
 */
export type EmoteSearchIndex = {
  /** Provider, then code: the `:query` display order. */
  byProvider: readonly IndexedEmote[]
  /** By lowercased code, for prefix search. */
  byLower: readonly IndexedEmote[]
}

const NO_CATALOG: EmoteCatalog = new Map()
const indexes = new WeakMap<readonly EmoteEntry[], WeakMap<EmoteCatalog, EmoteSearchIndex>>()

function buildIndex(userEmotes: readonly EmoteEntry[], catalog: EmoteCatalog): EmoteSearchIndex {
  const seen = new Set<string>()
  const entries: IndexedEmote[] = []
  const add = (emote: EmoteEntry) => {
    if (seen.has(emote.code)) return
    seen.add(emote.code)
    entries.push({ emote, lower: lowerEmoteCode(emote), rank: PROVIDER_ORDER[emote.provider] })
  }
  for (const emote of userEmotes) add(emote)
  for (const emote of catalog.values()) add(emote)

  const byProvider = [...entries].sort(
    (left, right) => left.rank - right.rank || compareText(left.emote.code, right.emote.code)
  )
  const byLower = entries.sort((left, right) => compareText(left.lower, right.lower))
  return { byProvider, byLower }
}

/** The user's own Twitch emotes, then the channel and global third-party ones. Cached per input. */
export function emoteSearchIndex(userEmotes: readonly EmoteEntry[], catalog: EmoteCatalog | null): EmoteSearchIndex {
  const key = catalog ?? NO_CATALOG
  let byCatalog = indexes.get(userEmotes)
  if (!byCatalog) {
    byCatalog = new WeakMap()
    indexes.set(userEmotes, byCatalog)
  }
  let index = byCatalog.get(key)
  if (!index) {
    index = buildIndex(userEmotes, key)
    byCatalog.set(key, index)
  }
  return index
}

/** `:query` completion: emotes whose code contains the query, Twitch first. */
export function findEmoteSuggestions(word: string, index: EmoteSearchIndex): EmoteSuggestion[] {
  if (!word.startsWith(':')) return []
  const query = word.slice(1).toLowerCase()
  if (query.length < MIN_COLON_QUERY) return []

  // Already in display order, so stop at the limit.
  const matches: EmoteSuggestion[] = []
  for (const entry of index.byProvider) {
    if (!entry.lower.includes(query)) continue
    matches.push(entry.emote)
    if (matches.length === SUGGESTION_LIMIT) break
  }
  return matches
}

function compareInline(left: IndexedEmote, right: IndexedEmote) {
  return (
    left.emote.code.length - right.emote.code.length ||
    left.rank - right.rank ||
    compareText(left.emote.code, right.emote.code)
  )
}

/**
 * Quick suggestions for the word being typed: emotes that start with it.
 * Mentions, `:` completion and commands have their own pickers, so they're skipped.
 */
export function findInlineEmoteSuggestions(word: string, index: EmoteSearchIndex): EmoteSuggestion[] {
  if (word.length < MIN_COLON_QUERY || /^[@:/]/.test(word)) return []
  const query = word.toLowerCase()
  const list = index.byLower

  // First code at or after the query; the prefix matches follow it.
  let low = 0
  let high = list.length
  while (low < high) {
    const middle = (low + high) >>> 1
    if (list[middle]!.lower < query) low = middle + 1
    else high = middle
  }

  // Keep the best few, sorted, as the range is walked.
  const best: IndexedEmote[] = []
  for (let position = low; position < list.length; position += 1) {
    const entry = list[position]!
    if (!entry.lower.startsWith(query)) break
    // Already typed out in full; nothing to suggest.
    if (entry.emote.code === word) continue
    if (best.length === SUGGESTION_LIMIT && compareInline(entry, best[best.length - 1]!) >= 0) continue
    let slot = best.length
    while (slot > 0 && compareInline(entry, best[slot - 1]!) < 0) slot -= 1
    best.splice(slot, 0, entry)
    if (best.length > SUGGESTION_LIMIT) best.pop()
  }
  return best.map((entry) => entry.emote)
}

// ---------- chatters ----------

export type ChatterSuggestion = {
  login: string
  displayName: string
  nickname: string | null
  /** Inserted after the "@". */
  mention: string
}

function mentionToken(chatter: ChannelChatter) {
  return chatter.displayName.toLowerCase() === chatter.login ? chatter.displayName : chatter.login
}

/**
 * `@query` completion, ranked like Peepochat: nickname matches first, then an
 * exact login, then whoever spoke most recently.
 */
export function findChatterSuggestions(
  word: string,
  chatters: readonly ChannelChatter[],
  nicknames: ReadonlyMap<string, string>
): ChatterSuggestion[] {
  if (!word.startsWith('@')) return []
  const needle = word.slice(1).toLowerCase()

  const byNickname: ChannelChatter[] = []
  const byName: ChannelChatter[] = []
  for (const chatter of chatters) {
    const nickname = nicknames.get(chatter.login)
    if (nickname && nickname.toLowerCase().startsWith(needle)) {
      byNickname.push(chatter)
    } else if (
      !needle ||
      chatter.login.startsWith(needle) ||
      chatter.displayName.toLowerCase().startsWith(needle)
    ) {
      byName.push(chatter)
    }
  }

  const nicknameOf = (chatter: ChannelChatter) => nicknames.get(chatter.login) ?? ''
  byNickname.sort((left, right) => {
    const exact =
      Number(nicknameOf(left).toLowerCase() !== needle) - Number(nicknameOf(right).toLowerCase() !== needle)
    return exact || right.lastSeenAt - left.lastSeenAt
  })
  byName.sort((left, right) => {
    const exact = needle ? Number(left.login !== needle) - Number(right.login !== needle) : 0
    return (
      exact ||
      right.lastSeenAt - left.lastSeenAt ||
      compareText(left.displayName.toLowerCase(), right.displayName.toLowerCase())
    )
  })

  return [...byNickname, ...byName].slice(0, SUGGESTION_LIMIT).map((chatter) => {
    const nickname = nicknames.get(chatter.login) ?? null
    return {
      login: chatter.login,
      displayName: chatter.displayName,
      nickname,
      mention: nickname ?? mentionToken(chatter),
    }
  })
}

// ---------- nicknames ----------

const MENTION_PATTERN = /@([A-Za-z0-9_]+)/g
const WORD_CHAR = /[A-Za-z0-9_]/

/**
 * Turns "@nickname" back into "@login" before sending, so the real user gets
 * pinged. Only whole mentions that exactly match a nickname are replaced.
 */
export function applyNicknameMentions(text: string, loginByNickname: ReadonlyMap<string, string>): string {
  if (!text || loginByNickname.size === 0) return text
  let result = ''
  let lastIndex = 0
  for (const match of text.matchAll(MENTION_PATTERN)) {
    const start = match.index
    const end = start + match[0].length
    if (start > 0 && WORD_CHAR.test(text.charAt(start - 1))) continue
    if (end < text.length && WORD_CHAR.test(text.charAt(end))) continue
    const login = loginByNickname.get((match[1] ?? '').toLowerCase())
    if (!login) continue
    result += `${text.slice(lastIndex, start)}@${login}`
    lastIndex = end
  }
  return lastIndex === 0 ? text : result + text.slice(lastIndex)
}
