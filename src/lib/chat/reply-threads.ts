import type { ChatMessageRow, ChatRow } from '@/lib/chat/chat-store'
import type { TwitchChatMessage, TwitchChatReply } from '@/lib/twitch/twitch-chat'

export type ReplyTarget = {
  messageId: string
  threadId: string
  userName: string
  displayName: string
  text: string
  color: string | null
}

export type ReplyThreadSnapshot = {
  id: string
  userName: string
  displayName: string
  text: string
  color: string | null
}

export type ReplyThread = {
  threadId: string
  rootRow: ChatMessageRow | null
  rootSnapshot: ReplyThreadSnapshot | null
  replies: ChatMessageRow[]
}

function threadIdOf(message: TwitchChatMessage) {
  return message.reply
    ? message.reply.threadRootMessageId || message.reply.parentMessageId
    : message.id
}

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

export function hasReplyThread(rows: readonly ChatRow[], target: ReplyTarget): boolean {
  if (target.threadId !== target.messageId) return true
  for (const row of rows) {
    if (row.kind !== 'chat' || row.message.id === target.messageId) continue
    if (isMember(row.message, target.threadId)) return true
  }
  return false
}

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
    const quoting = replies.find((row) => row.message.reply?.parentMessageId === threadId)?.message
      .reply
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
