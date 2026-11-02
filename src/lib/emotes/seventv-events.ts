import type { SevenTvEmote } from '@/lib/emotes/emotes'
import { closeSocket } from '@/lib/net/http'

/**
 * 7TV's EventAPI: tells us when a channel's emotes change, so chat picks
 * them up without a reload. Ported from Peepochat, which follows 7TV's own
 * extension (their server is thinly documented):
 * https://github.com/SevenTV/Extension/blob/master/src/worker/worker.events.ts
 *
 * Its timers stop with the rest of JS while Pocket is in the background on
 * Android. That's fine: a socket that died meanwhile is noticed and reopened
 * when the app comes back. After a while in the background the store can
 * `pause()` it outright, then refetch emotes when it resumes.
 */

const EVENT_API_URL = 'wss://events.7tv.io/v3'

const Opcode = {
  Dispatch: 0,
  Hello: 1,
  Heartbeat: 2,
  Reconnect: 4,
  Ack: 5,
  Subscribe: 35,
  Unsubscribe: 36,
} as const

const DEFAULT_HEARTBEAT_INTERVAL_MS = 25_000
const HEARTBEAT_TIMEOUT_MULTIPLIER = 3
const RECONNECT_MIN_MS = 1_000
const RECONNECT_MAX_MS = 120_000
/** Close code for "already subscribed": a client bug, so don't loop. */
const ALREADY_SUBSCRIBED = 4009

export type SevenTvEmoteSetUpdate = {
  emoteSetId: string
  actorName: string
  added: SevenTvEmote[]
  removed: { id: string; name: string }[]
  renamed: { id: string; oldName: string; newName: string }[]
}

export type SevenTvUserEmoteSetChange = {
  userId: string
  actorName: string
  emoteSetId: string
  connectionIndex: number
}

export type SevenTvEventHandlers = {
  onEmoteSetUpdate?: (event: SevenTvEmoteSetUpdate) => void
  onUserEmoteSetChange?: (event: SevenTvUserEmoteSetChange) => void
}

type SubscriptionType = 'emote_set.*' | 'user.*'
type Condition = { object_id: string } | { ctx: 'channel'; platform: 'TWITCH'; id: string }
type Subscription = { type: SubscriptionType; condition: Condition; refCount: number; confirmed: boolean }

type Json = Record<string, unknown>

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asString(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function conditionKey(condition: Condition) {
  return 'object_id' in condition ? `object_id=${condition.object_id}` : `channel:TWITCH:${condition.id}`
}

function subscriptionKey(type: SubscriptionType, condition: Condition) {
  return `${type}|${conditionKey(condition)}`
}

function actorName(body: Json) {
  return isRecord(body.actor) ? asString(body.actor.display_name) || asString(body.actor.username) : ''
}

/** Entries in a change list that are about emotes (others are set metadata). */
function emoteEntries(...lists: unknown[]): Json[] {
  return lists.flatMap(asArray).filter((entry): entry is Json => {
    if (!isRecord(entry)) return false
    const key = asString(entry.key)
    return !key || key === 'emotes'
  })
}

export class SevenTvEventClient {
  private socket: WebSocket | null = null
  private readonly desired = new Map<string, Subscription>()
  private handlers: SevenTvEventHandlers = {}
  private heartbeatIntervalMs = DEFAULT_HEARTBEAT_INTERVAL_MS
  private lastHeartbeatAt = 0
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private reconnectAttempt = 0
  private shouldReconnect = false
  private generation = 0
  private sessionReady = false
  private sessionId = ''
  /** Closed on purpose; subscriptions are kept for `resume()`. */
  private paused = false

  get isPaused() {
    return this.paused
  }

  setHandlers(handlers: SevenTvEventHandlers) {
    this.handlers = handlers
  }

  /** Follow one Twitch channel: its emote set, its 7TV user, and channel-scoped sets. */
  subscribeRoom(roomId: string, emoteSetId: string, userId: string) {
    if (emoteSetId) this.retain('emote_set.*', { object_id: emoteSetId })
    if (userId) this.retain('user.*', { object_id: userId })
    this.retain('emote_set.*', { ctx: 'channel', platform: 'TWITCH', id: roomId })
  }

  unsubscribeRoom(roomId: string, emoteSetId: string, userId: string) {
    if (emoteSetId) this.release('emote_set.*', { object_id: emoteSetId })
    if (userId) this.release('user.*', { object_id: userId })
    this.release('emote_set.*', { ctx: 'channel', platform: 'TWITCH', id: roomId })
  }

  /** Close the socket but keep the subscriptions. Nothing reconnects until `resume()`. */
  pause() {
    if (this.paused) return
    this.paused = true
    this.closeConnection()
  }

  /** Reopen after `pause()`. Returns false if it wasn't paused. Changes made meanwhile were missed. */
  resume(): boolean {
    if (!this.paused) return false
    this.paused = false
    if (this.desired.size > 0) {
      this.shouldReconnect = true
      this.openSocket()
    }
    return true
  }

  /** Reopen the socket if it died while JS was paused. */
  ensureAlive() {
    if (this.paused || this.desired.size === 0) return
    const stale = Date.now() - this.lastHeartbeatAt > this.heartbeatIntervalMs * HEARTBEAT_TIMEOUT_MULTIPLIER
    if (!this.socket || this.socket.readyState > WebSocket.OPEN || (this.sessionReady && stale)) {
      this.shouldReconnect = true
      this.openSocket()
    }
  }

  disconnect() {
    this.closeConnection()
    this.desired.clear()
  }

  private closeConnection() {
    this.shouldReconnect = false
    this.reconnectAttempt = 0
    this.generation += 1
    this.sessionReady = false
    this.sessionId = ''
    this.clearTimers()
    const socket = this.socket
    this.socket = null
    closeSocket(socket)
  }

  private retain(type: SubscriptionType, condition: Condition) {
    const key = subscriptionKey(type, condition)
    const existing = this.desired.get(key)
    if (existing) {
      existing.refCount += 1
      return
    }
    this.desired.set(key, { type, condition, refCount: 1, confirmed: false })
    if (this.paused) return
    this.shouldReconnect = true
    if (!this.socket || this.socket.readyState > WebSocket.OPEN) this.openSocket()
    this.send(Opcode.Subscribe, { type, condition })
  }

  private release(type: SubscriptionType, condition: Condition) {
    const key = subscriptionKey(type, condition)
    const existing = this.desired.get(key)
    if (!existing) return
    existing.refCount -= 1
    if (existing.refCount > 0) return
    this.desired.delete(key)
    this.send(Opcode.Unsubscribe, { type, condition })
    if (this.desired.size === 0) this.disconnect()
  }

  private openSocket() {
    this.clearTimers()
    this.sessionReady = false
    const previous = this.socket
    this.socket = null
    closeSocket(previous)
    for (const subscription of this.desired.values()) subscription.confirmed = false

    const generation = ++this.generation
    const socket = new WebSocket(EVENT_API_URL)
    this.socket = socket
    this.lastHeartbeatAt = Date.now()
    const current = () => generation === this.generation && this.socket === socket

    socket.onopen = () => {
      if (!current()) return
      this.reconnectAttempt = 0
      this.lastHeartbeatAt = Date.now()
    }
    socket.onmessage = (event) => {
      if (current()) this.handleMessage(event.data)
    }
    socket.onerror = () => {
      if (current()) closeSocket(socket)
    }
    socket.onclose = (event) => {
      if (generation !== this.generation) return
      if (this.socket === socket) this.socket = null
      this.sessionReady = false
      this.clearHeartbeat()
      if (event.code === ALREADY_SUBSCRIBED) {
        this.shouldReconnect = false
        return
      }
      if (this.shouldReconnect && this.desired.size > 0) this.scheduleReconnect()
    }
  }

  private send(op: number, d: unknown) {
    const socket = this.socket
    if (!socket || socket.readyState !== WebSocket.OPEN || !this.sessionReady) return
    socket.send(JSON.stringify({ op, d }))
  }

  private handleMessage(raw: unknown) {
    if (typeof raw !== 'string') return
    let message: unknown
    try {
      message = JSON.parse(raw)
    } catch {
      return
    }
    if (!isRecord(message) || typeof message.op !== 'number') return
    switch (message.op) {
      case Opcode.Hello:
        this.onHello(message.d)
        break
      case Opcode.Heartbeat:
        this.lastHeartbeatAt = Date.now()
        break
      case Opcode.Dispatch:
        this.onDispatch(message.d)
        break
      case Opcode.Ack:
        this.onAck(message.d)
        break
      case Opcode.Reconnect:
        this.socket?.close()
        break
    }
  }

  private onHello(data: unknown) {
    const previousSession = this.sessionId
    if (isRecord(data)) {
      const interval = data.heartbeat_interval
      if (typeof interval === 'number' && interval > 0) this.heartbeatIntervalMs = interval
      this.sessionId = asString(data.session_id)
    }
    this.sessionReady = true
    this.lastHeartbeatAt = Date.now()
    this.startHeartbeatMonitor()
    // A resumed session keeps its subscriptions; a new one needs them again.
    if (!previousSession || previousSession !== this.sessionId) {
      for (const subscription of this.desired.values()) {
        subscription.confirmed = false
        this.send(Opcode.Subscribe, { type: subscription.type, condition: subscription.condition })
      }
    }
  }

  private onAck(data: unknown) {
    if (!isRecord(data) || asString(data.command) !== 'SUBSCRIBE' || !isRecord(data.data)) return
    const type = asString(data.data.type)
    if (!isRecord(data.data.condition)) return
    const key = subscriptionKey(type as SubscriptionType, data.data.condition as Condition)
    const subscription = this.desired.get(key)
    if (subscription) subscription.confirmed = true
  }

  private onDispatch(data: unknown) {
    if (!isRecord(data) || !isRecord(data.body)) return
    const type = asString(data.type)
    if (type === 'emote_set.update') this.onEmoteSetUpdate(data.body)
    else if (type === 'user.update') this.onUserUpdate(data.body)
  }

  private onEmoteSetUpdate(body: Json) {
    const emoteSetId = asString(body.id)
    if (!emoteSetId) return

    const added: SevenTvEmote[] = []
    for (const entry of emoteEntries(body.pushed, body.added)) {
      const value = entry.value
      if (isRecord(value) && asString(value.id) && asString(value.name)) added.push(value as SevenTvEmote)
    }

    const removed: SevenTvEmoteSetUpdate['removed'] = []
    for (const entry of emoteEntries(body.pulled, body.removed)) {
      if (!isRecord(entry.old_value)) continue
      const id = asString(entry.old_value.id)
      const name = asString(entry.old_value.name)
      if (id && name) removed.push({ id, name })
    }

    const renamed: SevenTvEmoteSetUpdate['renamed'] = []
    for (const entry of emoteEntries(body.updated)) {
      if (!isRecord(entry.old_value) || !isRecord(entry.value)) continue
      const id = asString(entry.value.id) || asString(entry.old_value.id)
      const oldName = asString(entry.old_value.name)
      const newName = asString(entry.value.name)
      if (id && oldName && newName && oldName !== newName) renamed.push({ id, oldName, newName })
    }

    if (added.length === 0 && removed.length === 0 && renamed.length === 0) return
    this.handlers.onEmoteSetUpdate?.({ emoteSetId, actorName: actorName(body), added, removed, renamed })
  }

  private onUserUpdate(body: Json) {
    const userId = asString(body.id)
    if (!userId) return
    for (const updated of asArray(body.updated)) {
      if (!isRecord(updated) || asString(updated.key) !== 'connections') continue
      const connectionIndex =
        typeof updated.index === 'number' && Number.isFinite(updated.index) ? updated.index : -1
      for (const field of asArray(updated.value)) {
        if (!isRecord(field) || asString(field.key) !== 'emote_set') continue
        const oldId = isRecord(field.old_value) ? asString(field.old_value.id) : ''
        const emoteSetId = isRecord(field.value) ? asString(field.value.id) : ''
        if (!oldId || !emoteSetId || oldId === emoteSetId) continue
        this.handlers.onUserEmoteSetChange?.({ userId, actorName: actorName(body), emoteSetId, connectionIndex })
      }
    }
  }

  private startHeartbeatMonitor() {
    this.clearHeartbeat()
    this.heartbeatTimer = setInterval(() => {
      if (Date.now() - this.lastHeartbeatAt > this.heartbeatIntervalMs * HEARTBEAT_TIMEOUT_MULTIPLIER) {
        this.socket?.close()
      }
    }, this.heartbeatIntervalMs)
  }

  private scheduleReconnect() {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    const attempt = this.reconnectAttempt++
    const delay = Math.min(RECONNECT_MAX_MS, RECONNECT_MIN_MS * 2 ** Math.min(attempt, 6))
    this.reconnectTimer = setTimeout(
      () => {
        this.reconnectTimer = null
        if (this.shouldReconnect && this.desired.size > 0) this.openSocket()
      },
      delay + Math.floor(Math.random() * 500)
    )
  }

  private clearHeartbeat() {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer)
    this.heartbeatTimer = null
  }

  private clearTimers() {
    this.clearHeartbeat()
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    this.reconnectTimer = null
  }
}
