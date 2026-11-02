/** Wording for shared chat notices, matching Peepochat. */

export type SharedChatParticipant = {
  userId: string
  login: string
  displayName: string
}

function joinEnglishList(items: string[]): string {
  if (items.length === 1) return items[0]!
  if (items.length === 2) return `${items[0]} and ${items[1]}`
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`
}

/** "This room is sharing chat with A and B.", leaving out the room itself. */
export function formatSharedChatNotice(
  participants: SharedChatParticipant[],
  roomId: string | null,
  variant: 'active' | 'now'
): string | null {
  const names = participants
    .filter((participant) => participant.userId !== roomId)
    .map((participant) => participant.displayName.trim() || participant.login)
    .filter(Boolean)
  if (names.length === 0) return null
  const verb = variant === 'now' ? 'is now sharing chat' : 'is sharing chat'
  return `This room ${verb} with ${joinEnglishList(names)}.`
}

export const SHARED_CHAT_ENDED_NOTICE = 'This room is no longer sharing a chat.'

/** Same set of channels, in any order. */
export function participantKey(ids: string[]): string {
  return [...new Set(ids)].sort().join(',')
}
