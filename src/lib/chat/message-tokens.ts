import {
  twitchEmoteUrl,
  type EmoteCatalog,
  type EmoteEntry,
} from '@/lib/emotes/emotes'
import { matchCheermote, type CheermoteCatalog } from '@/lib/twitch/cheermotes'
import type { TwitchChatGif, TwitchEmote } from '@/lib/twitch/twitch-chat'

export type EmoteToken = {
  kind: 'emote'
  emote: EmoteEntry
  overlays: EmoteEntry[] | null
}

export type MessageToken =
  | { kind: 'text'; text: string }
  | { kind: 'mention'; text: string; login: string }
  | { kind: 'link'; text: string; url: string }
  | EmoteToken
  /** A bits cheer, like "Cheer100": the tier's image, then the amount in its color. */
  | { kind: 'cheer'; text: string; url: string; amount: number; color: string }
  /** A Tier 2/3 subscriber GIF. `text` is the part of the message it replaces. */
  | { kind: 'gif'; text: string; url: string; id: string }

export type TokenizedMessage = {
  tokens: MessageToken[]
  mentionsSelf: boolean
}

const LINK_PATTERN =
  /^(?:https?:\/\/\S+|www\.\S+\.\S+|(?:[\w-]+\.)+(?:com|net|org|tv|gg|io|co|me|dev|app|ly|be|xyz|tw)(?:[/?#]\S*)?)$/i
const MENTION_PATTERN = /^@([A-Za-z0-9_]{1,25})/
const TRAILING_PUNCTUATION = /[.,!?:;)'"]+$/

function linkUrl(word: string) {
  return /^https?:\/\//i.test(word) ? word : `https://${word}`
}

export type TokenizeOptions = {
  /** Twitch emotes from the IRC tag, sorted by position. */
  twitchEmotes: readonly TwitchEmote[]
  gifs?: readonly TwitchChatGif[]
  catalog: EmoteCatalog | null
  /** Set only for messages with bits; words like "Cheer100" become cheers. */
  cheermotes?: CheermoteCatalog | null
  selfLogin: string | null
  /** Stack zero-width emotes on the emote before them. Off renders them inline. */
  zeroWidth?: boolean
}

type Span = { start: number; end: number; emote?: TwitchEmote; gif?: TwitchChatGif }

/**
 * Splits a chat message into render tokens. Each word becomes its own token so
 * the row can wrap word-by-word around inline emotes (spacing comes from the
 * row's column gap, so tokens carry no whitespace).
 */
export function tokenizeMessage(text: string, options: TokenizeOptions): TokenizedMessage {
  const { twitchEmotes, gifs = [], catalog, cheermotes = null, selfLogin, zeroWidth = true } = options
  const tokens: MessageToken[] = []
  const self = selfLogin?.toLowerCase() ?? null
  // A word can only spell the login if the whole text contains it.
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

  // Cheers win over emotes with the same code, like in Peepochat.
  const pushCheer = (word: string) => {
    const cheer = cheermotes ? matchCheermote(cheermotes, word) : null
    if (!cheer) return false
    tokens.push({ kind: 'cheer', text: word, url: cheer.url, amount: cheer.amount, color: cheer.color })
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
        if (login === self) mentionsSelf = true
        tokens.push({ kind: 'mention', text: word, login })
        continue
      }

      if (selfInText && word.replace(TRAILING_PUNCTUATION, '').toLowerCase() === self) {
        mentionsSelf = true
      }

      if (LINK_PATTERN.test(word)) {
        tokens.push({ kind: 'link', text: word, url: linkUrl(word) })
        continue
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
      tokens.push({ kind: 'gif', text: text.slice(span.start, cursor), url: span.gif.url, id: span.gif.id })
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

/**
 * Whether a message mentions `selfLogin`, by the same rules as
 * `tokenizeMessage` but without building tokens. Cheap enough to run on every
 * message while Pocket is in the background.
 */
export function textMentionsLogin(text: string, selfLogin: string | null): boolean {
  const self = selfLogin?.toLowerCase()
  if (!self || !text.toLowerCase().includes(self)) return false
  for (const word of text.split(/\s+/)) {
    if (!word) continue
    const mention = MENTION_PATTERN.exec(word)
    if (mention) {
      if (mention[1]!.toLowerCase() === self) return true
      continue
    }
    if (word.replace(TRAILING_PUNCTUATION, '').toLowerCase() === self) return true
  }
  return false
}
