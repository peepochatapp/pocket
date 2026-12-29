import { z } from 'zod'

import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'

export const chatSplitSchema = z.object({
  id: z.string().min(1),
  channels: z.tuple([z.string(), z.string()]),
  focused: z.string().catch(''),
})

export type ChatSplit = z.infer<typeof chatSplitSchema>

type ChannelEntry = { login: string }

export function createChatSplit(first: string, second: string): ChatSplit {
  return {
    id: `split-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
    channels: [first, second],
    focused: first,
  }
}

export function findSplit(splits: ChatSplit[], login: string): ChatSplit | null {
  return splits.find((split) => split.channels.includes(login)) ?? null
}

/**
 * A split only exists while its channels are next to each other in the channel
 * list, and its sides follow the list's order.
 */
export function normalizeSplits(
  splits: ChatSplit[],
  channels: ChannelEntry[],
  activeChannelLogin: string,
): ChatSplit[] {
  if (splits.length === 0) return splits
  const positions = new Map(channels.map((channel, index) => [channel.login, index]))
  const ids = new Set<string>()
  const used = new Set<string>()
  let changed = false

  const next = splits.flatMap((split) => {
    const [a, b] = split.channels.map(normalizeChannelLogin) as [string, string]
    const from = positions.get(a)
    const to = positions.get(b)
    if (
      from === undefined ||
      to === undefined ||
      Math.abs(from - to) !== 1 ||
      ids.has(split.id) ||
      used.has(a) ||
      used.has(b)
    ) {
      changed = true
      return []
    }
    ids.add(split.id)
    used.add(a)
    used.add(b)

    const [first, second] = from < to ? [a, b] : [b, a]
    const reordered = first !== split.channels[0] || second !== split.channels[1]
    const focused = [activeChannelLogin, split.focused].find(
      (login) => login === first || login === second,
    )
    if (!reordered && focused === split.focused) return [split]
    changed = true
    return [
      {
        ...split,
        channels: reordered ? ([first, second] as [string, string]) : split.channels,
        focused: focused ?? first,
      },
    ]
  })

  return changed ? next : splits
}

export function pairChannels<T extends ChannelEntry>(
  channels: T[],
  splits: ChatSplit[],
  first: string,
  second: string,
): { channels: T[]; splits: ChatSplit[] } | null {
  const firstIndex = channels.findIndex((channel) => channel.login === first)
  const secondIndex = channels.findIndex((channel) => channel.login === second)
  if (firstIndex === -1 || secondIndex === -1 || firstIndex === secondIndex) return null
  const next = channels.filter((channel) => channel.login !== first && channel.login !== second)
  next.splice(Math.min(firstIndex, secondIndex), 0, channels[firstIndex]!, channels[secondIndex]!)
  return {
    channels: next,
    splits: [
      ...splits.filter(
        (split) => !split.channels.includes(first) && !split.channels.includes(second),
      ),
      createChatSplit(first, second),
    ],
  }
}

export function insertBesideSplits<T extends ChannelEntry>(
  channels: T[],
  splits: ChatSplit[],
  channel: T,
  index: number,
): T[] {
  let at = Math.min(Math.max(0, index), channels.length)
  const before = channels[at - 1]
  const after = channels[at]
  if (before && after && findSplit(splits, before.login)?.channels.includes(after.login)) at += 1
  return [...channels.slice(0, at), channel, ...channels.slice(at)]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export type PeepochatSplit = Record<string, unknown> & { id: string; channels: string[] }

function paneOrder(node: unknown): string[] {
  if (!isRecord(node)) return []
  if (typeof node.channel === 'string') return [normalizeChannelLogin(node.channel)]
  if (!Array.isArray(node.children)) return []
  return node.children.flatMap((child) => (isRecord(child) ? paneOrder(child.node) : []))
}

export function peepochatSplits(layout: unknown): PeepochatSplit[] {
  if (!isRecord(layout) || !Array.isArray(layout.splits)) return []
  return layout.splits.flatMap((split) => {
    if (!isRecord(split) || typeof split.id !== 'string' || !Array.isArray(split.channels))
      return []
    const channels = [
      ...new Set(
        split.channels
          .filter((login): login is string => typeof login === 'string')
          .map(normalizeChannelLogin)
          .filter(Boolean),
      ),
    ]
    if (channels.length === 2) {
      const panes = paneOrder(split.layout)
      const [first, second] = channels.map((login) => panes.indexOf(login)) as [number, number]
      if (second !== -1 && second < first) channels.reverse()
    }
    return split.id && channels.length >= 2 ? [{ ...split, id: split.id, channels }] : []
  })
}

export function pairsFromPeepochat(layout: unknown): ChatSplit[] {
  return peepochatSplits(layout).flatMap(({ id, channels }) =>
    channels.length === 2
      ? [{ id, channels: channels as [string, string], focused: channels[0]! }]
      : [],
  )
}
