import type { ChatMessageRow, ChatRow } from '@/lib/chat/chat-store'
import type { TwitchChatMessage, TwitchChatReply } from '@/lib/twitch/twitch-chat'

/** The message a reply goes to, plus enough to show it when it's left the buffer. */
export type ReplyTarget = {
  messageId: string
  /** The first message of the thread; Twitch threads are flat under it. */
  threadId: string
  userName: string
  displayName: string
  text: string
  color: string | null
}

/** The thread's first message when it has scrolled out of the buffer: what the replies' tags say about it. */
export type ReplyThreadSnapshot = {
  id: string
  userName: string
  displayName: string
  text: string
  color: string | null
}

export type ReplyThread = {
  threadId: string
  /** The first message, if it's still in the buffer. */
  rootRow: ChatMessageRow | null
  /** Otherwise what's known of it; null when no reply quoted it either. */
  rootSnapshot: ReplyThreadSnapshot | null
  /** The rest of the thread, oldest first. */
  replies: ChatMessageRow[]
}

function threadIdOf(message: TwitchChatMessage) {
  return message.reply ? message.reply.threadRootMessageId || message.reply.parentMessageId : message.id
}

/** Replying to this message joins its thread, or starts one. */
export function replyTargetFromMessage(message: TwitchChatMessage): ReplyTarget {
  return {
    messageId: message.id,
    threadId: threadIdOf(message),
    userName: message.userName,
    displayName: message.displayName,
    text: message.text,
    color: message.color,
  }
}

/** The message a received reply answered. */
export function replyTargetFromReply(reply: TwitchChatReply): ReplyTarget {
  return {
    messageId: reply.parentMessageId,
    threadId: reply.threadRootMessageId || reply.parentMessageId,
    userName: reply.parentUserName,
    displayName: reply.parentDisplayName,
    text: reply.parentBody,
    color: reply.parentColor,
  }
}

function isMember(message: TwitchChatMessage, threadId: string) {
  if (message.id === threadId) return true
  const reply = message.reply
  if (!reply) return false
  return reply.threadRootMessageId === threadId || reply.parentMessageId === threadId
}

/**
 * Whether replying to `target` joins a thread that already has more in it:
 * it's a reply itself, or something in the buffer already replied to it.
 */
export function hasReplyThread(rows: readonly ChatRow[], target: ReplyTarget): boolean {
  if (target.threadId !== target.messageId) return true
  for (const row of rows) {
    if (row.kind !== 'chat' || row.message.id === target.messageId) continue
    if (isMember(row.message, target.threadId)) return true
  }
  return false
}

/** Every buffered message in the thread. `rows` is newest first, as the store keeps it. */
export function buildReplyThread(rows: readonly ChatRow[], seed: ReplyTarget): ReplyThread {
  const { threadId } = seed
  let rootRow: ChatMessageRow | null = null
  const replies: ChatMessageRow[] = []

  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i]!
    if (row.kind !== 'chat' || !isMember(row.message, threadId)) continue
    if (row.message.id === threadId) rootRow = row
    else replies.push(row)
  }

  let rootSnapshot: ReplyThreadSnapshot | null = null
  if (!rootRow) {
    const quoting = replies.find((row) => row.message.reply?.parentMessageId === threadId)?.message.reply
    if (quoting) {
      rootSnapshot = {
        id: threadId,
        userName: quoting.parentUserName,
        displayName: quoting.parentDisplayName,
        text: quoting.parentBody,
        color: quoting.parentColor,
      }
    } else if (seed.messageId === threadId) {
      const { userName, displayName, text, color } = seed
      rootSnapshot = { id: threadId, userName, displayName, text, color }
    }
  }

  return { threadId, rootRow, rootSnapshot, replies }
}

export function threadSize(thread: ReplyThread) {
  return thread.replies.length + (thread.rootRow || thread.rootSnapshot ? 1 : 0)
}
