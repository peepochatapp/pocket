import { useSyncExternalStore } from 'react'

import { getJsonItem, removeItem, setJsonItem } from '@/lib/peepochat/storage'
import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'

// Ported from Peepochat's notification center (src/lib/highlights/notification-center.ts).
// Unlike Peepochat it's saved to the phone, since Android may close Pocket
// while it's in the background.

export const MAX_NOTIFICATIONS_PER_TAB = 100
const MAX_DISMISSED_MISSED_PING_IDS = 500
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

/** Same shape as a ping; found in history after the fact. */
export type MissedPingNotification = PingNotification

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
  missed: MissedPingNotification[]
  /** Missed pings the user removed, so history doesn't bring them back. */
  dismissedMissedIds: string[]
}

export type NotificationCenterSnapshot = {
  pingNotifications: PingNotification[]
  liveNotifications: LiveNotification[]
  missedPingNotifications: MissedPingNotification[]
  pingCount: number
  liveCount: number
  missedCount: number
  /** What the bell shows. Missed pings don't count, as in Peepochat. */
  totalCount: number
}

let state: State = { pings: [], live: [], missed: [], dismissedMissedIds: [] }
const listeners = new Set<() => void>()
let snapshot = buildSnapshot()
let hydrated = false
let saveQueued = false

function countUnread(items: Readable[]) {
  let count = 0
  for (const item of items) if (item.readAt === null) count += 1
  return count
}

function buildSnapshot(): NotificationCenterSnapshot {
  const pingCount = countUnread(state.pings)
  const liveCount = countUnread(state.live)
  return {
    pingNotifications: state.pings,
    liveNotifications: state.live,
    missedPingNotifications: state.missed,
    pingCount,
    liveCount,
    missedCount: countUnread(state.missed),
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
  return items.length <= MAX_NOTIFICATIONS_PER_TAB ? items : items.slice(0, MAX_NOTIFICATIONS_PER_TAB)
}

function newestFirst(left: { receivedAt: string }, right: { receivedAt: string }) {
  return Date.parse(right.receivedAt) - Date.parse(left.receivedAt)
}

function pingId(channelLogin: string, messageId: string) {
  return `ping:${channelLogin}:${messageId}`
}

function missedId(channelLogin: string, messageId: string) {
  return `missed:${channelLogin}:${messageId}`
}

function rememberDismissed(ids: string[], add: string[]) {
  const next = [...ids.filter((id) => !add.includes(id)), ...add]
  return next.length > MAX_DISMISSED_MISSED_PING_IDS ? next.slice(-MAX_DISMISSED_MISSED_PING_IDS) : next
}

/** Returns a new list, or null when nothing changed. */
function setRead<T extends Readable>(items: T[], read: boolean, match: (item: T) => boolean): T[] | null {
  const readAt = new Date().toISOString()
  let changed = false
  const next = items.map((item) => {
    if ((item.readAt !== null) === read || !match(item)) return item
    changed = true
    return { ...item, readAt: read ? readAt : null }
  })
  return changed ? next : null
}

// ---------- persistence ----------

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
  typeof item.id === 'string' && typeof item.channelLogin === 'string' && typeof item.wentLiveAt === 'string'

/** Loads saved notifications, keeping any that arrived while loading. Call once at startup. */
export async function hydrateNotificationCenter() {
  if (hydrated) return
  const saved = await getJsonItem<unknown>(STORAGE_KEY).catch(() => null)
  if (hydrated) return
  hydrated = true
  if (!isRecord(saved)) {
    queueSave()
    return
  }
  // Items added while loading win, but keep a read state saved earlier.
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
  const dismissedMissedIds = rememberDismissed(
    Array.isArray(saved.dismissedMissedIds)
      ? saved.dismissedMissedIds.filter((id): id is string => typeof id === 'string')
      : [],
    state.dismissedMissedIds
  )
  const pings = cap(merge(state.pings, readList<PingNotification>(saved.pings, isPing)))
  // Missed pings added before loading finished couldn't check what was
  // dismissed or already seen live; check again now.
  const dismissed = new Set(dismissedMissedIds)
  const seen = new Set(pings.map((entry) => entry.id))
  const missed = merge(state.missed, readList<MissedPingNotification>(saved.missed, isPing)).filter(
    (entry) => !dismissed.has(entry.id) && !seen.has(pingId(entry.channelLogin, entry.messageId))
  )
  commit({
    pings,
    live: cap(merge(state.live, readList<LiveNotification>(saved.live, isLive))),
    missed: cap(missed.sort(newestFirst)),
    dismissedMissedIds,
  })
}

/** Signed out: forget everything. */
export function resetNotificationCenter() {
  state = { pings: [], live: [], missed: [], dismissedMissedIds: [] }
  snapshot = buildSnapshot()
  for (const listener of listeners) listener()
  void removeItem(STORAGE_KEY)
}

// ---------- adding ----------

type NewPing = Omit<PingNotification, 'id' | 'readAt'> & { readAt?: string | null }

/** Returns false if it was already there. */
export function addPingNotification(notification: NewPing): boolean {
  const channelLogin = normalizeChannelLogin(notification.channelLogin)
  const id = pingId(channelLogin, notification.messageId)
  if (state.pings.some((entry) => entry.id === id)) return false

  // Seen live after all: it isn't missed.
  const missed = missedId(channelLogin, notification.messageId)
  const hadMissed = state.missed.some((entry) => entry.id === missed)

  commit({
    pings: cap([{ ...notification, id, channelLogin, readAt: notification.readAt ?? null }, ...state.pings]),
    ...(hadMissed
      ? {
          missed: state.missed.filter((entry) => entry.id !== missed),
          dismissedMissedIds: rememberDismissed(state.dismissedMissedIds, [missed]),
        }
      : null),
  })
  return true
}

export function addMissedPingNotifications(notifications: NewPing[]): number {
  if (notifications.length === 0) return 0
  const existing = new Set(state.missed.map((entry) => entry.id))
  const dismissed = new Set(state.dismissedMissedIds)
  const live = new Set(state.pings.map((entry) => entry.id))
  const added: MissedPingNotification[] = []

  for (const notification of notifications) {
    const channelLogin = normalizeChannelLogin(notification.channelLogin)
    const id = missedId(channelLogin, notification.messageId)
    if (existing.has(id) || dismissed.has(id) || live.has(pingId(channelLogin, notification.messageId))) continue
    existing.add(id)
    added.push({ ...notification, id, channelLogin, readAt: notification.readAt ?? null })
  }
  if (added.length === 0) return 0

  commit({ missed: cap([...added, ...state.missed].sort(newestFirst)) })
  return added.length
}

export function addLiveNotification(
  notification: Omit<LiveNotification, 'id' | 'readAt'> & { readAt?: string | null }
): boolean {
  const channelLogin = normalizeChannelLogin(notification.channelLogin)
  const id = `live:${channelLogin}:${notification.wentLiveAt}`
  if (state.live.some((entry) => entry.id === id)) return false
  commit({ live: cap([{ ...notification, id, channelLogin, readAt: notification.readAt ?? null }, ...state.live]) })
  return true
}

// ---------- read state ----------

type Tab = 'pings' | 'live' | 'missed'

function updateRead(tab: Tab, read: boolean, match: (item: PingNotification | LiveNotification) => boolean) {
  const next = setRead<PingNotification | LiveNotification>(state[tab], read, match)
  if (next) commit({ [tab]: next })
}

/** Pings and live notifications for a channel the user just looked at. Missed pings stay. */
export function markChannelNotificationsRead(login: string) {
  const channelLogin = normalizeChannelLogin(login)
  const match = (item: { channelLogin: string }) => item.channelLogin === channelLogin
  const pings = setRead(state.pings, true, match)
  const live = setRead(state.live, true, match)
  if (pings || live) commit({ ...(pings ? { pings } : null), ...(live ? { live } : null) })
}

// ---------- removing ----------

/** The missed-ping ids to remember for removed pings, so history doesn't bring them back. */
function forgottenMissedIds(tab: Tab, removed: { id: string }[]) {
  if (tab === 'missed') return removed.map((entry) => entry.id)
  if (tab === 'pings') {
    return (removed as PingNotification[]).map((entry) => missedId(entry.channelLogin, entry.messageId))
  }
  return []
}

function remove(tab: Tab, shouldRemove: (entry: { id: string }) => boolean) {
  const items = state[tab] as { id: string }[]
  const removed = items.filter(shouldRemove)
  if (removed.length === 0) return
  const forgotten = forgottenMissedIds(tab, removed)
  commit({
    [tab]: items.filter((entry) => !shouldRemove(entry)),
    ...(forgotten.length > 0 ? { dismissedMissedIds: rememberDismissed(state.dismissedMissedIds, forgotten) } : null),
  })
}

const dismiss = (tab: Tab, id: string) => remove(tab, (entry) => entry.id === id)
const dismissAll = (tab: Tab) => remove(tab, () => true)

export const notificationCenter = {
  markRead: (tab: Tab, id: string) => updateRead(tab, true, (item) => item.id === id),
  markUnread: (tab: Tab, id: string) => updateRead(tab, false, (item) => item.id === id),
  markAllRead: (tab: Tab) => updateRead(tab, true, () => true),
  dismiss,
  dismissAll,
  markChannelRead: markChannelNotificationsRead,
}

export type NotificationTab = Tab

// ---------- React ----------

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const getSnapshot = () => snapshot
const getTotal = () => snapshot.totalCount

export function useNotificationCenter(): NotificationCenterSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot)
}

export function useNotificationUnreadCount(): number {
  return useSyncExternalStore(subscribe, getTotal)
}

export function formatLiveNotificationText(gameName: string, title: string) {
  const game = gameName.trim()
  const streamTitle = title.trim()
  if (game && streamTitle) return `Playing ${game} — ${streamTitle}`
  if (game) return `Playing ${game}`
  if (streamTitle) return streamTitle
  return 'Live now'
}
