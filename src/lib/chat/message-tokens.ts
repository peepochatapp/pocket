import {
  twitchEmoteUrl,
  type EmoteCatalog,
  type EmoteEntry,
} from '@/lib/emotes/emotes'
import type { TwitchEmote } from '@/lib/twitch/twitch-chat'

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

/**
 * Splits a chat message into render tokens. Each word becomes its own token so
 * the row can wrap word-by-word around inline emotes (spacing comes from the
 * row's column gap, so tokens carry no whitespace).
 */
export function tokenizeMessage(
  text: string,
  twitchEmotes: readonly TwitchEmote[],
  catalog: EmoteCatalog | null,
  selfLogin: string | null,
  /** Stack zero-width emotes on the emote before them. Off renders them inline. */
  zeroWidth = true
): TokenizedMessage {
  const tokens: MessageToken[] = []
  const self = selfLogin?.toLowerCase() ?? null
  let mentionsSelf = false

  const pushEmote = (emote: EmoteEntry) => {
    const previous = tokens[tokens.length - 1]
    if (zeroWidth && emote.zeroWidth && previous?.kind === 'emote') {
      previous.overlays = [...(previous.overlays ?? []), emote]
      return
    }
    tokens.push({ kind: 'emote', emote, overlays: null })
  }

  const pushWords = (segment: string) => {
    if (!segment) return
    const words = segment.split(/\s+/)
    for (const word of words) {
      if (!word) continue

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

      if (self && word.replace(TRAILING_PUNCTUATION, '').toLowerCase() === self) {
        mentionsSelf = true
      }

      if (LINK_PATTERN.test(word)) {
        tokens.push({ kind: 'link', text: word, url: linkUrl(word) })
        continue
      }

      tokens.push({ kind: 'text', text: word })
    }
  }

  let cursor = 0
  for (const emote of twitchEmotes) {
    if (emote.start < cursor) continue
    pushWords(text.slice(cursor, emote.start))
    pushEmote({
      id: emote.id,
      code: emote.code,
      provider: 'twitch',
      url: emote.provider === 'twitch' ? twitchEmoteUrl(emote.id) : emote.imageUrl,
      aspect: emote.provider === 'twitch' ? 1 : undefined,
    })
    cursor = emote.end + 1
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
