import {
  createTwitchEventSubSubscription,
  deleteTwitchEventSubSubscription,
  TwitchApiError,
} from '@/lib/twitch/twitch-api'
import { devChatLogger } from '@/lib/dev-logger'
import { closeSocket } from '@/lib/net/http'

import { asRecord, asString } from './parse'

const EVENTSUB_URL = 'wss://eventsub.wss.twitch.tv/ws?keepalive_timeout_seconds=30'
const RECONNECT_MIN_MS = 1_000
const RECONNECT_MAX_MS = 60_000
const SEEN_IDS_LIMIT = 500
const CREATE_CONCURRENCY = 3
const CREATE_RETRY_MAX = 5
const CREATE_RETRY_FALLBACK_MS = 1_000
const KEEPALIVE_GRACE_MS = 5_000

export type EventSubAuth = {
  accessToken: string
  clientId: string
  userId: string
}

export type EventSubDesiredSubscription = {
  type: string
  version: string
  condition: Record<string, string>
  channelLogin: string
}

export type EventSubNotification = {
  messageId: string
  timestamp: string
  type: string
  event: Record<string, unknown>
  channelLogin: string | null
}

type ActiveSubscription = {
  type: string
  condition: Record<string, string>
  channelLogin: string
  helixId: string | null
  status: 'pending' | 'enabled' | 'failed'
}

function conditionKey(condition: Record<string, string>) {
  return Object.keys(condition)
    .sort()
    .map((key) => `${key}=${condition[key]}`)
    .join('&')
}

function subscriptionKey(type: string, version: string, condition: Record<string, string>) {
  return `${type}|${version}|${conditionKey(condition)}`
}

function stringRecord(value: unknown): Record<string, string> {
  const record = asRecord(value)
  if (!record) return {}
  return Object.fromEntries(Object.entries(record).map(([key, entry]) => [key, asString(entry)]))
}

export class EventSubClient {
  private auth: EventSubAuth | null = null
  private onNotification: (notification: EventSubNotification) => void
  private desired = new Map<string, EventSubDesiredSubscription>()
  private desiredSignature = ''
  private active = new Map<string, ActiveSubscription>()
  private denied = new Set<string>()
  private socket: WebSocket | null = null
  private migrating: WebSocket | null = null
  private sessionId: string | null = null
  private keepaliveMs = 30_000
  private lastMessageAt = 0
  private reconnectAt = 0
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private reconnectAttempt = 0
  private connectGeneration = 0
  private syncGeneration = 0
  private syncInFlight: Promise<void> | null = null
  private syncQueued = false
  private seenIds = new Set<string>()
  private seenOrder: string[] = []
  private waits: { at: number; resolve: () => void }[] = []

  constructor(onNotification: (notification: EventSubNotification) => void) {
    this.onNotification = onNotification
  }

  configure(auth: EventSubAuth | null, subscriptions: EventSubDesiredSubscription[]) {
    const previous = this.auth
    this.auth = auth
    if (!auth || subscriptions.length === 0) {
      this.desired.clear()
      this.desiredSignature = ''
      this.disconnect()
      return
    }
    if (
      previous &&
      (previous.userId !== auth.userId || previous.accessToken !== auth.accessToken)
    ) {
      this.denied.clear()
      this.disconnect()
    }

    const next = new Map<string, EventSubDesiredSubscription>()
    for (const subscription of subscriptions) {
      next.set(
        subscriptionKey(subscription.type, subscription.version, subscription.condition),
        subscription,
      )
    }
    const signature = [...next.keys()].sort().join('\n')
    const changed = signature !== this.desiredSignature
    if (changed) this.denied.clear()
    this.desired = next
    this.desiredSignature = signature

    this.ensureConnected()
    if (changed) this.queueSync()
  }

  disconnect() {
    this.connectGeneration += 1
    this.syncGeneration += 1
    this.syncInFlight = null
    this.syncQueued = false
    this.clearReconnect()
    this.sessionId = null
    this.closeSocket(this.migrating)
    this.migrating = null
    this.closeSocket(this.socket)
    this.socket = null
    this.active.clear()
  }

  resume() {
    if (!this.wanted) return
    if (!this.socket) {
      this.clearReconnect()
      this.reconnectAttempt = 0
      this.open(EVENTSUB_URL)
    } else {
      this.pump(Date.now())
    }
  }

  pump(now: number) {
    this.flushWaits(now)
    if (!this.wanted) return
    if (this.reconnectAt && now >= this.reconnectAt) {
      this.clearReconnect()
      this.open(EVENTSUB_URL)
      return
    }
    if (this.socket && now - this.lastMessageAt > this.keepaliveMs + KEEPALIVE_GRACE_MS) {
      devChatLogger.debug('eventsub:keepalive-timeout', { silentMs: now - this.lastMessageAt })
      this.dropSocket()
    }
  }

  private get wanted() {
    if (!this.auth) return false
    for (const key of this.desired.keys()) if (!this.denied.has(key)) return true
    return false
  }

  private ensureConnected() {
    if (!this.wanted || this.socket || this.reconnectAt) return
    this.open(EVENTSUB_URL)
  }

  private open(url: string, migration = false) {
    this.clearReconnect()
    if (!migration) {
      this.closeSocket(this.migrating)
      this.migrating = null
      this.closeSocket(this.socket)
      this.sessionId = null
      this.active.clear()
    }

    const generation = ++this.connectGeneration
    const socket = new WebSocket(url)
    this.socket = socket
    this.lastMessageAt = Date.now()
    const isCurrent = () =>
      this.migrating === socket || (generation === this.connectGeneration && this.socket === socket)

    socket.onopen = () => {
      // Backoff resets once a subscription works, not here: Twitch closes sockets with none.
      if (isCurrent()) this.lastMessageAt = Date.now()
    }
    socket.onmessage = (event) => {
      if (isCurrent()) this.handleFrame(event.data)
    }
    socket.onerror = () => {
      if (isCurrent()) closeSocket(socket)
    }
    socket.onclose = () => {
      if (this.migrating === socket) {
        this.migrating = null
        return
      }
      if (generation !== this.connectGeneration || this.socket !== socket) return
      this.socket = null
      this.sessionId = null
      this.active.clear()
      this.scheduleReconnect()
    }
  }

  private dropSocket() {
    const socket = this.socket
    this.connectGeneration += 1
    this.socket = null
    this.sessionId = null
    this.active.clear()
    this.closeSocket(socket)
    this.scheduleReconnect()
  }

  private handleFrame(raw: unknown) {
    if (typeof raw !== 'string') return
    let frame: { metadata?: Record<string, unknown>; payload?: unknown }
    try {
      frame = JSON.parse(raw)
    } catch {
      return
    }
    const metadata = asRecord(frame.metadata)
    const type = asString(metadata?.message_type)
    if (!type) return
    this.lastMessageAt = Date.now()

    const id = asString(metadata?.message_id)
    if (id) {
      if (this.seenIds.has(id)) return
      this.seenIds.add(id)
      this.seenOrder.push(id)
      if (this.seenOrder.length > SEEN_IDS_LIMIT) this.seenIds.delete(this.seenOrder.shift()!)
    }

    const payload = asRecord(frame.payload)
    switch (type) {
      case 'session_welcome':
        this.handleWelcome(asRecord(payload?.session))
        break
      case 'session_reconnect':
        this.handleReconnect(asString(asRecord(payload?.session)?.reconnect_url))
        break
      case 'notification':
        this.handleNotification(id, asString(metadata?.message_timestamp), payload)
        break
      case 'revocation':
        this.handleRevocation(asRecord(payload?.subscription))
        break
      default:
        break
    }
  }

  private handleWelcome(session: Record<string, unknown> | null) {
    const sessionId = asString(session?.id)
    if (!sessionId) return
    const keepalive = Number(session?.keepalive_timeout_seconds)
    if (Number.isFinite(keepalive) && keepalive > 0) this.keepaliveMs = keepalive * 1000
    this.sessionId = sessionId

    if (this.migrating) {
      this.closeSocket(this.migrating)
      this.migrating = null
      return
    }
    this.active.clear()
    // A sync still running is for an old session; don't let it hold up this one,
    // since Twitch closes a socket that has no subscriptions after 10 seconds.
    this.syncInFlight = null
    this.syncQueued = false
    this.queueSync()
  }

  private handleReconnect(url: string) {
    if (!url) {
      this.dropSocket()
      return
    }
    this.migrating = this.socket
    this.open(url, true)
  }

  private handleNotification(
    messageId: string,
    timestamp: string,
    payload: Record<string, unknown> | null,
  ) {
    const subscription = asRecord(payload?.subscription)
    const event = asRecord(payload?.event)
    if (!subscription || !event) return
    const type = asString(subscription.type)
    const key = subscriptionKey(
      type,
      asString(subscription.version),
      stringRecord(subscription.condition),
    )
    const active = this.active.get(key)
    if (active && !active.helixId) {
      active.helixId = asString(subscription.id) || null
      active.status = 'enabled'
    }
    this.onNotification({
      messageId,
      timestamp,
      type,
      event,
      channelLogin: active?.channelLogin ?? this.desired.get(key)?.channelLogin ?? null,
    })
  }

  private handleRevocation(subscription: Record<string, unknown> | null) {
    if (!subscription) return
    const type = asString(subscription.type)
    const condition = conditionKey(stringRecord(subscription.condition))
    let removed = false
    for (const [key, active] of this.active) {
      if (active.type !== type || conditionKey(active.condition) !== condition) continue
      this.active.delete(key)
      removed = true
    }
    if (removed) this.queueSync()
  }

  private queueSync() {
    if (this.syncInFlight) {
      this.syncQueued = true
      return
    }
    const run: Promise<void> = this.sync().finally(() => {
      if (this.syncInFlight !== run) return
      this.syncInFlight = null
      if (this.syncQueued) {
        this.syncQueued = false
        this.queueSync()
      }
    })
    this.syncInFlight = run
  }

  private async sync() {
    const auth = this.auth
    const sessionId = this.sessionId
    if (!auth || !sessionId) return
    const generation = ++this.syncGeneration
    const stale = () => generation !== this.syncGeneration || this.sessionId !== sessionId

    for (const [key, active] of [...this.active]) {
      if (this.desired.has(key)) continue
      this.active.delete(key)
      if (!active.helixId) continue
      try {
        await deleteTwitchEventSubSubscription({ ...auth, subscriptionId: active.helixId })
      } catch {}
      if (stale()) return
    }

    const toCreate: [string, EventSubDesiredSubscription][] = []
    for (const [key, desired] of this.desired) {
      const existing = this.active.get(key)
      if (existing && existing.status !== 'failed') {
        existing.channelLogin = desired.channelLogin
        continue
      }
      if (this.denied.has(key)) continue
      this.active.set(key, {
        type: desired.type,
        condition: desired.condition,
        channelLogin: desired.channelLogin,
        helixId: null,
        status: 'pending',
      })
      toCreate.push([key, desired])
    }

    let cursor = 0
    const worker = async () => {
      while (cursor < toCreate.length) {
        const [key, desired] = toCreate[cursor++]!
        const pending = this.active.get(key)
        if (!pending || pending.status !== 'pending') continue
        try {
          const created = await this.create(auth, sessionId, desired, stale)
          if (stale()) return
          pending.helixId = created.id || null
          pending.status = 'enabled'
          this.reconnectAttempt = 0
        } catch (error) {
          if (stale()) return
          const status = error instanceof TwitchApiError ? error.status : 0
          pending.status = status === 409 ? 'enabled' : 'failed'
          if (status === 409) this.reconnectAttempt = 0
          if (status === 401 || status === 403) this.denied.add(key)
          if (status !== 409)
            devChatLogger.debug('eventsub:subscribe-failed', { type: desired.type, status })
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(CREATE_CONCURRENCY, toCreate.length) }, worker))
    if (stale()) return
    if (!this.wanted) {
      devChatLogger.debug('eventsub:all-denied', { count: this.desired.size })
      this.disconnect()
    }
  }

  private async create(
    auth: EventSubAuth,
    sessionId: string,
    desired: EventSubDesiredSubscription,
    stale: () => boolean,
  ) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await createTwitchEventSubSubscription({
          accessToken: auth.accessToken,
          clientId: auth.clientId,
          subscription: {
            type: desired.type,
            version: desired.version,
            condition: desired.condition,
            transport: { method: 'websocket', session_id: sessionId },
          },
        })
      } catch (error) {
        const rateLimited = error instanceof TwitchApiError && error.status === 429
        if (stale() || !rateLimited || attempt >= CREATE_RETRY_MAX) throw error
        await this.wait(error.retryAfterMs || CREATE_RETRY_FALLBACK_MS * 2 ** attempt)
        if (stale()) throw error
      }
    }
  }

  private scheduleReconnect() {
    if (!this.wanted || this.reconnectAt) return
    const delay = Math.min(RECONNECT_MAX_MS, RECONNECT_MIN_MS * 2 ** this.reconnectAttempt)
    this.reconnectAttempt += 1
    this.reconnectAt = Date.now() + delay
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      if (!this.reconnectAt) return
      this.clearReconnect()
      this.open(EVENTSUB_URL)
    }, delay)
  }

  private clearReconnect() {
    this.reconnectAt = 0
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    this.reconnectTimer = null
  }

  private closeSocket(socket: WebSocket | null) {
    closeSocket(socket)
  }

  private wait(ms: number) {
    return new Promise<void>((resolve) => {
      const entry = { at: Date.now() + ms, resolve: () => {} }
      const timer = setTimeout(() => entry.resolve(), ms)
      entry.resolve = () => {
        clearTimeout(timer)
        this.waits = this.waits.filter((wait) => wait !== entry)
        resolve()
      }
      this.waits.push(entry)
    })
  }

  private flushWaits(now: number) {
    for (const wait of this.waits) if (now >= wait.at) wait.resolve()
  }
}
