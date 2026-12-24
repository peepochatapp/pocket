import { twitchEmoteUrl, type EmoteCatalog, type EmoteEntry } from '@/lib/emotes/emotes'
import { matchCheermote, type CheermoteCatalog } from '@/lib/twitch/cheermotes'
import type { TwitchChatGif, TwitchEmote } from '@/lib/twitch/twitch-chat'

export type EmoteStack = {
  emote: EmoteEntry
  overlays: EmoteEntry[] | null
}

export type EmoteToken = EmoteStack & { kind: 'emote' }

export type MessageToken =
  | { kind: 'text'; text: string }
  | { kind: 'mention'; text: string; login: string }
  | { kind: 'link'; text: string; url: string }
  | EmoteToken
  | { kind: 'cheer'; text: string; url: string; amount: number; color: string }
  | { kind: 'gif'; text: string; url: string; id: string }

export type TokenizedMessage = {
  tokens: MessageToken[]
  mentionsSelf: boolean
}

const LINK_PATTERN =
  /^(?:https?:\/\/\S+|www\.\S+\.\S+|(?:[\w-]+\.)+(?:com|net|org|tv|gg|io|co|me|dev|app|ly|be|xyz|tw)(?:[/?#]\S*)?)$/i
const MENTION_PATTERN = /^@([A-Za-z0-9_]{1,25})/
const LOGIN_WORD_CHAR = /[A-Za-z0-9_]/
const WORD_SPAN = /\S+/g
const LINK_WRAPPERS = /^[([{"'<]+|[)\]}"'>.,!?;:]+$/g

function findLoginMentionInWord(
  word: string,
  self: string,
  wordOffset: number,
): { start: number; end: number } | null {
  if (LINK_PATTERN.test(word) || LINK_PATTERN.test(word.replace(LINK_WRAPPERS, ''))) return null
  const lower = word.toLowerCase()
  let from = 0
  while (from <= lower.length - self.length) {
    const index = lower.indexOf(self, from)
    if (index === -1) return null
    const end = index + self.length
    const before = index > 0 ? word.charAt(index - 1) : ''
    const after = end < word.length ? word.charAt(end) : ''
    const hasAt = before === '@'
    const beforeAt = hasAt && index > 1 ? word.charAt(index - 2) : ''
    const validStart = hasAt ? !LOGIN_WORD_CHAR.test(beforeAt) : !LOGIN_WORD_CHAR.test(before)
    const validEnd = !LOGIN_WORD_CHAR.test(after)
    if (validStart && validEnd) {
      return { start: wordOffset + (hasAt ? index - 1 : index), end: wordOffset + end }
    }
    from = index + 1
  }
  return null
}

function linkUrl(word: string) {
  return /^https?:\/\//i.test(word) ? word : `https://${word}`
}

export type TokenizeOptions = {
  twitchEmotes: readonly TwitchEmote[]
  gifs?: readonly TwitchChatGif[]
  catalog: EmoteCatalog | null
  cheermotes?: CheermoteCatalog | null
  selfLogin: string | null
  zeroWidth?: boolean
}

type Span = { start: number; end: number; emote?: TwitchEmote; gif?: TwitchChatGif }

export function tokenizeMessage(text: string, options: TokenizeOptions): TokenizedMessage {
  const {
    twitchEmotes,
    gifs = [],
    catalog,
    cheermotes = null,
    selfLogin,
    zeroWidth = true,
  } = options
  const tokens: MessageToken[] = []
  const self = selfLogin?.toLowerCase() ?? null
  const selfInText = self ? text.toLowerCase().includes(self) : false
  let mentionsSelf = false

  const pushEmote = (emote: EmoteEntry) => {
    const previous = tokens[tokens.length - 1]
    if (zeroWidth && emote.zeroWidth && previous?.kind === 'emote') {
      previous.overlays = [...(previous.overlays ?? []), emote]
      return
    }
    tokens.push({ kind: 'emote', emote, overlays: null })
  }

  const pushCheer = (word: string) => {
    const cheer = cheermotes ? matchCheermote(cheermotes, word) : null
    if (!cheer) return false
    tokens.push({
      kind: 'cheer',
      text: word,
      url: cheer.url,
      amount: cheer.amount,
      color: cheer.color,
    })
    return true
  }

  const pushWords = (segment: string) => {
    if (!segment) return
    const words = segment.split(/\s+/)
    for (const word of words) {
      if (!word) continue
      if (pushCheer(word)) continue

      const thirdParty = catalog?.get(word)
      if (thirdParty) {
        pushEmote(thirdParty)
        continue
      }

      const mention = MENTION_PATTERN.exec(word)
      if (mention) {
        const login = mention[1]!.toLowerCase()
        if (
          login === self ||
          (!mentionsSelf && selfInText && self && findLoginMentionInWord(word, self, 0) !== null)
        ) {
          mentionsSelf = true
        }
        tokens.push({ kind: 'mention', text: word, login })
        continue
      }

      if (LINK_PATTERN.test(word)) {
        tokens.push({ kind: 'link', text: word, url: linkUrl(word) })
        continue
      }

      if (!mentionsSelf && selfInText && self && findLoginMentionInWord(word, self, 0) !== null) {
        mentionsSelf = true
      }

      tokens.push({ kind: 'text', text: word })
    }
  }

  if (gifs.length === 0 && twitchEmotes.length === 0) {
    pushWords(text)
    return { tokens, mentionsSelf }
  }

  const spans: Span[] = [
    ...gifs.map((gif) => ({ start: gif.start, end: gif.end, gif })),
    ...twitchEmotes.map((emote) => ({ start: emote.start, end: emote.end, emote })),
  ].sort((a, b) => a.start - b.start)

  let cursor = 0
  for (const span of spans) {
    if (span.start < cursor) continue
    pushWords(text.slice(cursor, span.start))
    cursor = span.end + 1
    if (span.gif) {
      tokens.push({
        kind: 'gif',
        text: text.slice(span.start, cursor),
        url: span.gif.url,
        id: span.gif.id,
      })
      continue
    }
    const emote = span.emote!
    if (pushCheer(emote.code)) continue
    pushEmote({
      id: emote.id,
      code: emote.code,
      provider: 'twitch',
      url: emote.provider === 'twitch' ? twitchEmoteUrl(emote.id) : emote.imageUrl,
      aspect: emote.provider === 'twitch' ? 1 : undefined,
    })
  }
  pushWords(text.slice(cursor))

  return { tokens, mentionsSelf }
}

export function findLoginMention(
  text: string,
  selfLogin: string | null,
): { start: number; end: number } | null {
  const self = selfLogin?.trim().toLowerCase()
  if (!self || !text.toLowerCase().includes(self)) return null
  for (const match of text.matchAll(WORD_SPAN)) {
    const found = findLoginMentionInWord(match[0], self, match.index)
    if (found) return found
  }
  return null
}

export function textMentionsLogin(text: string, selfLogin: string | null): boolean {
  return findLoginMention(text, selfLogin) !== null
}
