import { useSyncExternalStore } from 'react'

import { getJsonItem, removeItem, setJsonItem } from '@/lib/peepochat/storage'
import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'

export const MAX_NOTIFICATIONS_PER_TAB = 100
const MAX_DISMISSED_PING_IDS = 500
const STORAGE_KEY = 'peepochat-pocket::notifications'

export type PingNotification = {
  id: string
  channelLogin: string
  messageId: string
  userName: string
  displayName: string
  text: string
  receivedAt: string
  ruleId: string
  matchPattern: string
  readAt: string | null
}

export type LiveNotification = {
  id: string
  channelLogin: string
  title: string
  gameName?: string
  wentLiveAt: string
  readAt: string | null
}

type Readable = { readAt: string | null }

type State = {
  pings: PingNotification[]
  live: LiveNotification[]
  dismissedPingIds: string[]
}

export type NotificationCenterSnapshot = {
  pingNotifications: PingNotification[]
  liveNotifications: LiveNotification[]
  pingCount: number
  liveCount: number
  unreadPingsByChannel: Readonly<Record<string, number>>
  totalCount: number
}

let state: State = { pings: [], live: [], dismissedPingIds: [] }
const listeners = new Set<() => void>()
let snapshot = buildSnapshot()
let hydrated = false
let saveQueued = false
const pendingHistoryIds = new Set<string>()

function countUnread(items: Readable[]) {
  let count = 0
  for (const item of items) if (item.readAt === null) count += 1
  return count
}

function buildSnapshot(): NotificationCenterSnapshot {
  const pingCount = countUnread(state.pings)
  const liveCount = countUnread(state.live)
  const unreadPingsByChannel: Record<string, number> = {}
  for (const ping of state.pings) {
    if (ping.readAt === null)
      unreadPingsByChannel[ping.channelLogin] = (unreadPingsByChannel[ping.channelLogin] ?? 0) + 1
  }
  return {
    pingNotifications: state.pings,
    liveNotifications: state.live,
    pingCount,
    liveCount,
    unreadPingsByChannel,
    totalCount: pingCount + liveCount,
  }
}

function commit(next: Partial<State>) {
  state = { ...state, ...next }
  snapshot = buildSnapshot()
  for (const listener of listeners) listener()
  queueSave()
}

/** Saves on a microtask: JS timers don't run while Pocket is in the background. */
function queueSave() {
  if (!hydrated || saveQueued) return
  saveQueued = true
  void Promise.resolve().then(() => {
    saveQueued = false
    void setJsonItem(STORAGE_KEY, state)
  })
}

function cap<T>(items: T[]) {
  return items.length <= MAX_NOTIFICATIONS_PER_TAB
    ? items
    : items.slice(0, MAX_NOTIFICATIONS_PER_TAB)
}

function newestFirst(left: { receivedAt: string }, right: { receivedAt: string }) {
  return Date.parse(right.receivedAt) - Date.parse(left.receivedAt)
}

function pingId(channelLogin: string, messageId: string) {
  return `ping:${channelLogin}:${messageId}`
}

function rememberDismissed(ids: string[], add: string[]) {
  const next = [...ids.filter((id) => !add.includes(id)), ...add]
  return next.length > MAX_DISMISSED_PING_IDS ? next.slice(-MAX_DISMISSED_PING_IDS) : next
}

function migrateMissedId(id: string) {
  return id.startsWith('missed:') ? `ping:${id.slice('missed:'.length)}` : id
}

function setRead<T extends Readable>(
  items: T[],
  read: boolean,
  match: (item: T) => boolean,
): T[] | null {
  const readAt = new Date().toISOString()
  let changed = false
  const next = items.map((item) => {
    if ((item.readAt !== null) === read || !match(item)) return item
    changed = true
    return { ...item, readAt: read ? readAt : null }
  })
  return changed ? next : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readList<T>(value: unknown, valid: (item: Record<string, unknown>) => boolean): T[] {
  return Array.isArray(value) ? (value.filter((item) => isRecord(item) && valid(item)) as T[]) : []
}

const isPing = (item: Record<string, unknown>) =>
  typeof item.id === 'string' &&
  typeof item.channelLogin === 'string' &&
  typeof item.messageId === 'string' &&
  typeof item.text === 'string' &&
  typeof item.receivedAt === 'string'

const isLive = (item: Record<string, unknown>) =>
  typeof item.id === 'string' &&
  typeof item.channelLogin === 'string' &&
  typeof item.title === 'string' &&
  typeof item.wentLiveAt === 'string'

export async function hydrateNotificationCenter() {
  if (hydrated) return
  const saved = await getJsonItem<unknown>(STORAGE_KEY).catch(() => null)
  if (hydrated) return
  hydrated = true
  if (!isRecord(saved)) {
    queueSave()
    return
  }
  const merge = <T extends { id: string; readAt: string | null }>(current: T[], stored: T[]) => {
    const byId = new Map(stored.map((item) => [item.id, item]))
    const ids = new Set(current.map((item) => item.id))
    return [
      ...current.map((item) => {
        const readAt = item.readAt ?? byId.get(item.id)?.readAt ?? null
        return readAt === item.readAt ? item : { ...item, readAt }
      }),
      ...stored.filter((item) => !ids.has(item.id)),
    ]
  }
  const savedDismissed = saved.dismissedPingIds ?? saved.dismissedMissedIds
  const dismissedPingIds = rememberDismissed(
    Array.isArray(savedDismissed)
      ? savedDismissed.filter((id): id is string => typeof id === 'string').map(migrateMissedId)
      : [],
    state.dismissedPingIds,
  )
  const legacyMissed = readList<PingNotification>(saved.missed, isPing).map((entry) => ({
    ...entry,
    id: migrateMissedId(entry.id),
    readAt: entry.readAt ?? entry.receivedAt,
  }))
  const storedPings = readList<PingNotification>(saved.pings, isPing)
  const storedIds = new Set(storedPings.map((entry) => entry.id))
  const dismissed = new Set(dismissedPingIds)
  const current = state.pings.filter(
    (entry) => !pendingHistoryIds.has(entry.id) || !dismissed.has(entry.id),
  )
  pendingHistoryIds.clear()
  const pings = merge(current, [
    ...storedPings,
    ...legacyMissed.filter((entry) => !storedIds.has(entry.id)),
  ])
  commit({
    pings: cap(pings.sort(newestFirst)),
    live: cap(merge(state.live, readList<LiveNotification>(saved.live, isLive))),
    dismissedPingIds,
  })
}

export function resetNotificationCenter() {
  state = { pings: [], live: [], dismissedPingIds: [] }
  pendingHistoryIds.clear()
  snapshot = buildSnapshot()
  for (const listener of listeners) listener()
  void removeItem(STORAGE_KEY)
}

type NewPing = Omit<PingNotification, 'id' | 'readAt'> & { readAt?: string | null }

export function addPingNotification(notification: NewPing): boolean {
  const channelLogin = normalizeChannelLogin(notification.channelLogin)
  const id = pingId(channelLogin, notification.messageId)
  if (state.pings.some((entry) => entry.id === id)) return false
  commit({
    pings: cap([
      { ...notification, id, channelLogin, readAt: notification.readAt ?? null },
      ...state.pings,
    ]),
  })
  return true
}

export function addMissedPingNotifications(notifications: NewPing[]): number {
  if (notifications.length === 0) return 0
  const existing = new Set(state.pings.map((entry) => entry.id))
  const dismissed = new Set(state.dismissedPingIds)
  const added: PingNotification[] = []

  for (const notification of notifications) {
    const channelLogin = normalizeChannelLogin(notification.channelLogin)
    const id = pingId(channelLogin, notification.messageId)
    if (existing.has(id) || dismissed.has(id)) continue
    existing.add(id)
    if (!hydrated) pendingHistoryIds.add(id)
    added.push({
      ...notification,
      id,
      channelLogin,
      readAt: notification.readAt ?? new Date().toISOString(),
    })
  }
  if (added.length === 0) return 0

  commit({ pings: cap([...added, ...state.pings].sort(newestFirst)) })
  return added.length
}

export function addLiveNotification(
  notification: Omit<LiveNotification, 'id' | 'readAt'> & { readAt?: string | null },
): boolean {
  const channelLogin = normalizeChannelLogin(notification.channelLogin)
  const id = `live:${channelLogin}:${notification.wentLiveAt}`
  if (state.live.some((entry) => entry.id === id)) return false
  commit({
    live: cap([
      { ...notification, id, channelLogin, readAt: notification.readAt ?? null },
      ...state.live,
    ]),
  })
  return true
}

type Tab = 'pings' | 'live'

function updateRead(
  tab: Tab,
  read: boolean,
  match: (item: PingNotification | LiveNotification) => boolean,
) {
  const next = setRead<PingNotification | LiveNotification>(state[tab], read, match)
  if (next) commit({ [tab]: next })
}

export function markChannelNotificationsRead(login: string) {
  const channelLogin = normalizeChannelLogin(login)
  const match = (item: { channelLogin: string }) => item.channelLogin === channelLogin
  const pings = setRead(state.pings, true, match)
  const live = setRead(state.live, true, match)
  if (pings || live) commit({ ...(pings ? { pings } : null), ...(live ? { live } : null) })
}

type Entry = PingNotification | LiveNotification

function remove(tab: Tab, shouldRemove: (entry: { id: string }) => boolean): Entry[] {
  const items = state[tab] as Entry[]
  const removed = items.filter(shouldRemove)
  if (removed.length === 0) return removed
  const forgotten = tab === 'pings' ? removed.map((entry) => entry.id) : []
  commit({
    [tab]: items.filter((entry) => !shouldRemove(entry)),
    ...(forgotten.length > 0
      ? { dismissedPingIds: rememberDismissed(state.dismissedPingIds, forgotten) }
      : null),
  })
  return removed
}

function entryTime(entry: Entry) {
  return Date.parse('receivedAt' in entry ? entry.receivedAt : entry.wentLiveAt)
}

function restore(tab: Tab, entries: Entry[]) {
  const items = state[tab] as Entry[]
  const present = new Set(items.map((entry) => entry.id))
  const back = entries.filter((entry) => !present.has(entry.id))
  if (back.length === 0) return
  const ids = new Set(back.map((entry) => entry.id))
  commit({
    [tab]: cap([...items, ...back].sort((left, right) => entryTime(right) - entryTime(left))),
    ...(tab === 'pings'
      ? { dismissedPingIds: state.dismissedPingIds.filter((id) => !ids.has(id)) }
      : null),
  })
}

const dismiss = (tab: Tab, id: string) => remove(tab, (entry) => entry.id === id)
const dismissAll = (tab: Tab) => remove(tab, () => true)
const dismissMany = (tab: Tab, ids: Iterable<string>) => {
  const set = new Set(ids)
  return remove(tab, (entry) => set.has(entry.id))
}
const setManyRead = (tab: Tab, ids: Iterable<string>, read: boolean) => {
  const set = new Set(ids)
  updateRead(tab, read, (item) => set.has(item.id))
}

export const notificationCenter = {
  markRead: (tab: Tab, id: string) => updateRead(tab, true, (item) => item.id === id),
  markUnread: (tab: Tab, id: string) => updateRead(tab, false, (item) => item.id === id),
  markAllRead: (tab: Tab) => updateRead(tab, true, () => true),
  setManyRead,
  dismiss,
  dismissMany,
  dismissAll,
  restore,
  markChannelRead: markChannelNotificationsRead,
}

export type NotificationTab = Tab

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const getSnapshot = () => snapshot
const getTotal = () => snapshot.totalCount
const getUnreadPingsByChannel = () => snapshot.unreadPingsByChannel
const getHasUnreadPings = () => snapshot.pingCount > 0

export function useNotificationCenter(): NotificationCenterSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot)
}

export function useNotificationUnreadCount(): number {
  return useSyncExternalStore(subscribe, getTotal)
}

export function useUnreadPingsByChannel(): Readonly<Record<string, number>> {
  return useSyncExternalStore(subscribe, getUnreadPingsByChannel)
}

export function useHasUnreadPings(): boolean {
  return useSyncExternalStore(subscribe, getHasUnreadPings)
}

export function formatLiveNotificationText(gameName: string, title: string) {
  const game = gameName.trim()
  const streamTitle = title.trim()
  if (game && streamTitle) return `Playing ${game} — ${streamTitle}`
  if (game) return `Playing ${game}`
  if (streamTitle) return streamTitle
  return 'Live now'
}
