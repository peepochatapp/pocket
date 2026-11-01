import { tokenizeMessage, type MessageToken } from '@/lib/chat/message-tokens'
import {
  buildEmoteCatalog,
  loadGlobalEmotes,
  loadRoomEmotes,
  reloadRoomEmotes,
  twitchEmoteUrl,
  type EmoteCatalog,
  type EmoteEntry,
  type ProviderEmotes,
} from '@/lib/emotes/emotes'
import type { SelfChannelRole } from '@/lib/chat/moderation'
import type { PingRule, TwitchAccount } from '@/lib/peepochat/config'
import {
  fetchChannelBadges,
  fetchGlobalBadges,
  fetchLiveStreams,
  fetchUserEmotes,
  type TwitchBadgeImage,
  type TwitchBadgeMap,
  type TwitchLiveStream,
} from '@/lib/twitch/twitch-api'
import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'
import {
  createClearChatModActionMessage,
  EMPTY_SYSTEM_MESSAGE_META,
  TwitchChatClient,
  type TwitchChatEvent,
  type TwitchChatMessage,
  type TwitchSystemMessage,
} from '@/lib/twitch/twitch-chat'
import { fetchRecentMessages } from '@/lib/twitch/recent-messages'

export type ChatMessageRow = {
  kind: 'chat'
  id: string
  message: TwitchChatMessage
  tokens: MessageToken[]
  badges: TwitchBadgeImage[]
  mentionsSelf: boolean
  historical: boolean
  deleted: boolean
  /** Position in the channel's history; neighbours differ by one. */
  seq: number
}

export type ChatNoticeRow = {
  kind: 'notice'
  id: string
  message: TwitchSystemMessage
  tokens: MessageToken[]
  seq: number
}

export type ChatRow = ChatMessageRow | ChatNoticeRow

/** Someone seen talking in a channel this session. */
export type ChannelChatter = {
  login: string
  displayName: string
  lastSeenAt: number
  isBroadcaster: boolean
  isModerator: boolean
  isVip: boolean
}

export type ChannelActivity = {
  unread: boolean
  mentions: number
}

export type ChatMeta = {
  connected: boolean
  /** True once the reader has connected at least once this session. */
  hasConnected: boolean
  activity: Record<string, ChannelActivity>
  live: Record<string, TwitchLiveStream>
  /** The signed-in user's role in each channel, once Twitch has told us. */
  roles: Record<string, SelfChannelRole>
}

type Room = {
  login: string
  roomId: string | null
  /** Newest first, ready for an inverted list. */
  rows: ChatRow[]
  /** Oldest first, waiting for the next flush. */
  pending: ChatRow[]
  ids: Set<string>
  dirty: boolean
  roomEmotes: ProviderEmotes | null
  catalog: EmoteCatalog | null
  badges: TwitchBadgeMap | null
  historyRequested: boolean
  listeners: Set<() => void>
  /** Ordered oldest to newest by last message, so the first key is evicted first. */
  chatters: Map<string, ChannelChatter>
  /** Snapshot for readers; rebuilt lazily after chatters change. */
  chatterList: ChannelChatter[] | null
  chatterListeners: Set<() => void>
  reloadingEmotes: boolean
  /** Last seq handed to a live row; counts up. */
  liveSeq: number
  /** Next seq for a history row; counts down, so history sits below live rows. */
  historySeq: number
}

/** Settings the store applies while building rows. */
export type ChatStoreOptions = {
  recentMessages: boolean
  clearChat: boolean
  providers: { bttv: boolean; ffz: boolean; '7tv': boolean }
  zeroWidth: boolean
  mentionPings: boolean
  pingRules: PingRule[]
}

const DEFAULT_OPTIONS: ChatStoreOptions = {
  recentMessages: true,
  clearChat: true,
  providers: { bttv: true, ffz: true, '7tv': true },
  zeroWidth: true,
  mentionPings: true,
  pingRules: [],
}

function compilePingRules(rules: PingRule[]): RegExp[] {
  return rules.flatMap((rule) => {
    const pattern = rule.pattern.trim()
    if (!rule.enabled || !pattern) return []
    try {
      return [new RegExp(pattern, 'i')]
    } catch {
      return []
    }
  })
}

type ChatterFlags = Pick<ChannelChatter, 'isBroadcaster' | 'isModerator' | 'isVip'>

const FLUSH_INTERVAL_MS = 100
const LIVE_POLL_MS = 60_000
const EMPTY_ROWS: ChatRow[] = []
const EMPTY_CHATTERS: ChannelChatter[] = []
// Per channel. Peepochat keeps 4096; a phone only needs a busy chat's regulars.
const CHATTER_CAP = 2000
// The chatter list re-sorts on every update, so tell readers at most once a second.
const CHATTER_NOTIFY_MS = 1000
const PROVIDER_NAMES = { '7tv': '7TV', bttv: 'BTTV', ffz: 'FFZ' } as const

function timestampMs(value: string) {
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : Date.now()
}

function systemNotice(channel: string, text: string): TwitchSystemMessage {
  return {
    id: `${channel}:local:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
    channel,
    roomId: null,
    text,
    headline: text,
    details: null,
    receivedAt: new Date().toISOString(),
    event: 'notice',
    level: 'info',
    accentColor: null,
    ...EMPTY_SYSTEM_MESSAGE_META,
  }
}

class ChatStore {
  private rooms = new Map<string, Room>()
  private channels: string[] = []
  private activeChannel = ''
  private account: TwitchAccount | null = null
  private maxRows = 200
  private options = DEFAULT_OPTIONS
  private pingPatterns: RegExp[] = []

  private reader: TwitchChatClient | null = null
  private sender: TwitchChatClient | null = null
  private senderToken: string | null = null

  private globalEmotes: ProviderEmotes | null = null
  private globalCatalog: EmoteCatalog | null = null
  private globalBadges: TwitchBadgeMap | null = null
  private globalBadgesFor: string | null = null
  private userEmotes: Promise<EmoteEntry[]> | null = null
  private userEmotesFor: string | null = null

  private flushTimer: ReturnType<typeof setTimeout> | null = null
  private chatterTimer: ReturnType<typeof setTimeout> | null = null
  private chatterDirty = new Set<Room>()
  private livePollTimer: ReturnType<typeof setInterval> | null = null

  private meta: ChatMeta = {
    connected: false,
    hasConnected: false,
    activity: {},
    live: {},
    roles: {},
  }
  private metaDirty = false
  private metaListeners = new Set<() => void>()

  // ---------- configuration ----------

  configure(options: {
    channels: string[]
    account: TwitchAccount | null
    maxRows: number
    options: ChatStoreOptions
  }) {
    this.maxRows = options.maxRows
    this.setOptions(options.options)
    this.ensureClients()
    this.setAccount(options.account)
    this.setChannels(options.channels)
  }

  private setOptions(options: ChatStoreOptions) {
    const previous = this.options
    this.options = options
    const providersChanged =
      previous.providers.bttv !== options.providers.bttv ||
      previous.providers.ffz !== options.providers.ffz ||
      previous.providers['7tv'] !== options.providers['7tv']
    const pingsChanged =
      previous.mentionPings !== options.mentionPings || previous.pingRules !== options.pingRules
    if (pingsChanged) this.pingPatterns = compilePingRules(options.pingRules)
    if (options.recentMessages && !previous.recentMessages) {
      for (const room of this.rooms.values()) {
        if (room.historyRequested) continue
        room.historyRequested = true
        void this.loadHistory(room)
      }
    }
    if (!providersChanged && !pingsChanged && previous.zeroWidth === options.zeroWidth) return

    if (providersChanged) {
      this.globalCatalog = this.globalEmotes ? this.buildCatalog(null) : null
      for (const room of this.rooms.values()) room.catalog = this.buildCatalog(room.roomEmotes)
    }
    for (const room of this.rooms.values()) this.rehydrate(room)
  }

  /** Drop emotes from providers the user turned off. */
  private filterProviders(emotes: ProviderEmotes | null): ProviderEmotes | null {
    if (!emotes) return null
    const { providers } = this.options
    return {
      '7tv': providers['7tv'] ? emotes['7tv'] : [],
      bttv: providers.bttv ? emotes.bttv : [],
      ffz: providers.ffz ? emotes.ffz : [],
    }
  }

  private buildCatalog(roomEmotes: ProviderEmotes | null): EmoteCatalog {
    return buildEmoteCatalog(this.filterProviders(roomEmotes), this.filterProviders(this.globalEmotes))
  }

  /** Leave every channel and close both connections. */
  disconnect() {
    this.setAccount(null)
    this.setChannels([])
  }

  private ensureClients() {
    if (this.reader) return
    this.reader = new TwitchChatClient((event) => this.handleReaderEvent(event), 'read')
    this.sender = new TwitchChatClient((event) => this.handleSenderEvent(event), 'send')
    void loadGlobalEmotes().then((emotes) => {
      this.globalEmotes = emotes
      this.globalCatalog = this.buildCatalog(null)
      for (const room of this.rooms.values()) {
        room.catalog = this.buildCatalog(room.roomEmotes)
        this.rehydrate(room)
      }
    })
  }

  private setAccount(account: TwitchAccount | null) {
    const previousLogin = this.account?.login ?? null
    this.account = account
    const token = account?.accessToken ?? null

    if (token !== this.senderToken) {
      this.senderToken = token
      this.sender?.close()
      if (Object.keys(this.meta.roles).length > 0) this.updateMeta({ roles: {} })
      if (account && token) {
        this.sender?.openSendSession({ accessToken: token, nick: account.login })
      }
    }

    if (account && this.globalBadgesFor !== account.id) {
      this.globalBadgesFor = account.id
      void fetchGlobalBadges(account.accessToken, account.clientId)
        .then((badges) => {
          this.globalBadges = badges
          for (const room of this.rooms.values()) this.rehydrate(room)
        })
        .catch(() => {
          this.globalBadgesFor = null
        })
      for (const room of this.rooms.values()) {
        if (room.roomId && !room.badges) this.loadChannelBadges(room)
      }
    }

    if (!account) {
      this.globalBadgesFor = null
      this.userEmotes = null
      this.userEmotesFor = null
    }

    if (previousLogin !== (account?.login ?? null)) {
      this.restartLivePolling()
    }
  }

  private setChannels(channels: string[]) {
    const next = channels.map(normalizeChannelLogin).filter(Boolean)
    const same =
      next.length === this.channels.length &&
      next.every((login, index) => login === this.channels[index])
    if (same) return

    const removed = this.channels.filter((login) => !next.includes(login))
    const added = next.filter((login) => !this.channels.includes(login))
    this.channels = next
    if (added.length > 0 && this.sender?.isConnected) this.sender.probeSendStatus(added)

    for (const login of removed) {
      this.rooms.delete(login)
      if (this.meta.activity[login] || this.meta.live[login] || this.meta.roles[login]) {
        const { [login]: _activity, ...activity } = this.meta.activity
        const { [login]: _live, ...live } = this.meta.live
        const { [login]: _role, ...roles } = this.meta.roles
        this.updateMeta({ activity, live, roles })
      }
    }

    for (const login of next) {
      const room = this.ensureRoom(login)
      if (!room.historyRequested && this.options.recentMessages) {
        room.historyRequested = true
        void this.loadHistory(room)
      }
    }

    if (next.length === 0) {
      this.reader?.close()
      this.updateMeta({ connected: false })
    } else {
      this.reader?.setChannels(next)
    }
    this.restartLivePolling()
  }

  setActiveChannel(login: string) {
    const normalized = normalizeChannelLogin(login)
    this.activeChannel = normalized
    this.markRead(normalized)
  }

  /** Clears the channel's unread dot and mention count. */
  markRead(login: string) {
    const normalized = normalizeChannelLogin(login)
    if (this.meta.activity[normalized]?.unread || this.meta.activity[normalized]?.mentions) {
      this.updateMeta({
        activity: {
          ...this.meta.activity,
          [normalized]: { unread: false, mentions: 0 },
        },
      })
    }
  }

  /** Called when the app returns to the foreground. */
  resume() {
    if (this.channels.length > 0 && this.reader && !this.reader.isConnected) {
      this.reader.forceReconnect('Resuming')
    }
    if (this.sender && this.senderToken && !this.sender.isConnected && this.account) {
      this.sender.close()
      this.sender.openSendSession({
        accessToken: this.senderToken,
        nick: this.account.login,
      })
    }
    void this.pollLive()
  }

  // ---------- subscriptions ----------

  subscribeRoom = (login: string, listener: () => void) => {
    const room = this.ensureRoom(normalizeChannelLogin(login))
    room.listeners.add(listener)
    return () => {
      room.listeners.delete(listener)
    }
  }

  getRows = (login: string): ChatRow[] =>
    this.rooms.get(normalizeChannelLogin(login))?.rows ?? EMPTY_ROWS

  subscribeMeta = (listener: () => void) => {
    this.metaListeners.add(listener)
    return () => {
      this.metaListeners.delete(listener)
    }
  }

  getMeta = () => this.meta

  subscribeChatters = (login: string, listener: () => void) => {
    const room = this.ensureRoom(normalizeChannelLogin(login))
    room.chatterListeners.add(listener)
    return () => {
      room.chatterListeners.delete(listener)
    }
  }

  getChatters = (login: string): ChannelChatter[] => {
    const room = this.rooms.get(normalizeChannelLogin(login))
    if (!room || room.chatters.size === 0) return EMPTY_CHATTERS
    room.chatterList ??= Array.from(room.chatters.values())
    return room.chatterList
  }

  /** Fetch the channel's 7TV, BTTV and FFZ emotes again and redraw chat. */
  async reloadEmotes(login: string): Promise<void> {
    const room = this.rooms.get(normalizeChannelLogin(login))
    if (!room || room.reloadingEmotes) return
    if (!room.roomId) {
      this.pushNotice(room.login, systemNotice(room.login, 'Emotes can be reloaded once chat has connected.'))
      return
    }

    room.reloadingEmotes = true
    // New subs or follows can unlock Twitch emotes too; refetch them on next use.
    this.userEmotes = null
    try {
      const { emotes, failed } = await reloadRoomEmotes(room.roomId, room.roomEmotes)
      if (this.rooms.get(room.login) !== room) return
      room.roomEmotes = emotes
      room.catalog = this.buildCatalog(emotes)
      this.rehydrate(room)

      let text = 'Emotes reloaded.'
      if (failed.length === 3) {
        text = "Couldn't reload emotes. Check your connection and try again."
      } else if (failed.length > 0) {
        text = `Emotes reloaded, but ${failed.map((provider) => PROVIDER_NAMES[provider]).join(' and ')} couldn't be reached.`
      }
      this.pushNotice(room.login, systemNotice(room.login, text))
    } finally {
      room.reloadingEmotes = false
    }
  }

  getRoomId(login: string): string | null {
    return this.rooms.get(normalizeChannelLogin(login))?.roomId ?? null
  }

  /** A user's messages still held in a channel's buffer, newest first. */
  getUserRows(channelLogin: string, userLogin: string): ChatMessageRow[] {
    const room = this.rooms.get(normalizeChannelLogin(channelLogin))
    if (!room) return []
    const target = userLogin.toLowerCase()
    // Pending rows are oldest first and haven't been flushed yet.
    return [...[...room.pending].reverse(), ...room.rows].filter(
      (row): row is ChatMessageRow => row.kind === 'chat' && row.message.userName.toLowerCase() === target
    )
  }

  getEmoteCatalog(login: string): EmoteCatalog | null {
    return this.rooms.get(normalizeChannelLogin(login))?.catalog ?? this.globalCatalog
  }

  getChannelEmotes(login: string): ProviderEmotes | null {
    return this.filterProviders(this.rooms.get(normalizeChannelLogin(login))?.roomEmotes ?? null)
  }

  getGlobalEmotes(): ProviderEmotes | null {
    return this.filterProviders(this.globalEmotes)
  }

  /** Twitch emotes the signed-in user can send (subs, follower, global). */
  loadUserEmotes(): Promise<EmoteEntry[]> {
    const account = this.account
    if (!account) return Promise.resolve([])
    if (!this.userEmotes || this.userEmotesFor !== account.id) {
      this.userEmotesFor = account.id
      this.userEmotes = fetchUserEmotes(account.id, account.accessToken, account.clientId)
        .then((emotes) =>
          emotes.map((emote) => ({
            id: emote.id,
            code: emote.name,
            provider: 'twitch' as const,
            url: twitchEmoteUrl(emote.id, emote.animated),
            aspect: 1,
          }))
        )
        .catch(() => {
          this.userEmotes = null
          return []
        })
    }
    return this.userEmotes
  }

  // ---------- sending ----------

  send(login: string, text: string, replyParentMessageId?: string | null): boolean {
    const channel = normalizeChannelLogin(login)
    if (!this.sender || !channel) return false

    const trimmed = text.trim()
    const isAction = /^\/me\s/i.test(trimmed)
    const body = isAction ? trimmed.replace(/^\/me\s+/i, '') : trimmed
    if (!body) return false

    const sent = this.sender.sendMessage(channel, body, {
      isAction,
      replyParentMessageId: replyParentMessageId ?? null,
    })
    if (!sent) {
      this.pushNotice(channel, systemNotice(channel, 'Not connected to Twitch yet. Try again in a moment.'))
    }
    return sent
  }

  // ---------- event handling ----------

  private handleReaderEvent(event: TwitchChatEvent) {
    switch (event.type) {
      case 'connected':
        this.updateMeta({ connected: true, hasConnected: true })
        break
      case 'disconnected':
      case 'connection-lost':
        if (this.meta.connected) this.updateMeta({ connected: false })
        break
      case 'room-state':
        if (event.state.roomId) {
          this.setRoomId(this.ensureRoom(normalizeChannelLogin(event.state.channel)), event.state.roomId)
        }
        break
      case 'message':
        this.ingestMessage(event.message, false)
        break
      case 'system':
        if (event.message.channel) {
          this.pushNotice(normalizeChannelLogin(event.message.channel), event.message)
        }
        break
      case 'clear-msg':
        this.markDeleted(normalizeChannelLogin(event.event.channel), (row) => row.id === event.event.messageId)
        break
      case 'clear-chat': {
        const channel = normalizeChannelLogin(event.event.channel)
        const target = event.event.targetUserName?.toLowerCase()
        if (target) {
          this.markDeleted(channel, (row) => row.message.userName.toLowerCase() === target)
          const notice = createClearChatModActionMessage(event.event)
          if (notice) this.pushNotice(channel, notice)
        } else {
          // Moderators keep their view, like in Peepochat.
          const role = this.meta.roles[channel]
          const room = this.rooms.get(channel)
          if (this.options.clearChat && room && !role?.isModerator && !role?.isBroadcaster) {
            this.flushRoom(room)
            room.rows = EMPTY_ROWS
            this.notifyRoom(room)
          }
          this.pushNotice(channel, systemNotice(channel, 'Chat was cleared by a moderator.'))
        }
        break
      }
      default:
        break
    }
  }

  private handleSenderEvent(event: TwitchChatEvent) {
    switch (event.type) {
      case 'connected':
        // Briefly join each channel so Twitch reports whether we're a mod there.
        this.sender?.probeSendStatus(this.channels)
        break
      case 'self-state': {
        const login = normalizeChannelLogin(event.state.channel)
        const current = this.meta.roles[login]
        const next = { isBroadcaster: event.state.isBroadcaster, isModerator: event.state.isModerator }
        if (current?.isBroadcaster !== next.isBroadcaster || current?.isModerator !== next.isModerator) {
          this.updateMeta({ roles: { ...this.meta.roles, [login]: next } })
        }
        break
      }
      case 'system':
        // Twitch rejected something we sent (slow mode, bans, rate limits);
        // surface it in the channel.
        if (event.message.channel) {
          this.pushNotice(normalizeChannelLogin(event.message.channel), event.message)
        }
        break
      default:
        break
    }
  }

  // ---------- rooms ----------

  private ensureRoom(login: string): Room {
    let room = this.rooms.get(login)
    if (!room) {
      room = {
        login,
        roomId: null,
        rows: EMPTY_ROWS,
        pending: [],
        ids: new Set(),
        dirty: false,
        roomEmotes: null,
        catalog: this.globalCatalog,
        badges: null,
        historyRequested: false,
        listeners: new Set(),
        chatters: new Map(),
        chatterList: null,
        chatterListeners: new Set(),
        reloadingEmotes: false,
        liveSeq: 0,
        historySeq: 0,
      }
      this.rooms.set(login, room)
    }
    return room
  }

  private setRoomId(room: Room, roomId: string) {
    if (room.roomId === roomId) return
    room.roomId = roomId
    void loadRoomEmotes(roomId).then((emotes) => {
      if (this.rooms.get(room.login) !== room) return
      room.roomEmotes = emotes
      room.catalog = this.buildCatalog(emotes)
      this.rehydrate(room)
    })
    this.loadChannelBadges(room)
  }

  private loadChannelBadges(room: Room) {
    const account = this.account
    if (!account || !room.roomId) return
    void fetchChannelBadges(room.roomId, account.accessToken, account.clientId)
      .then((badges) => {
        room.badges = badges
        this.rehydrate(room)
      })
      .catch(() => {})
  }

  private async loadHistory(room: Room) {
    try {
      const messages = await fetchRecentMessages(room.login, Math.min(this.maxRows, 150))
      if (this.rooms.get(room.login) !== room || messages.length === 0) return

      const roomId = messages.find((message) => message.roomId)?.roomId
      if (roomId) this.setRoomId(room, roomId)
      for (const message of messages) this.observeChatters(room, message)

      // Flush live rows first so history lands strictly before them.
      this.flushRoom(room)
      const history: ChatRow[] = []
      for (let index = messages.length - 1; index >= 0; index -= 1) {
        const message = messages[index]!
        if (room.ids.has(message.id)) continue
        room.ids.add(message.id)
        history.push(this.buildChatRow(room, message, true, room.historySeq--))
      }
      this.replaceRows(room, [...room.rows, ...history])
      this.notifyRoom(room)
    } catch {
      // History is a nice-to-have; live chat still works without it.
    }
  }

  private buildChatRow(
    room: Room,
    message: TwitchChatMessage,
    historical: boolean,
    seq: number
  ): ChatMessageRow {
    const self = this.account?.login ?? null
    const { tokens, mentionsSelf } = tokenizeMessage(
      message.text,
      message.emotes,
      room.catalog ?? this.globalCatalog,
      self,
      this.options.zeroWidth
    )
    const pinged =
      (this.options.mentionPings && mentionsSelf) ||
      this.pingPatterns.some((pattern) => pattern.test(message.text))
    // Replies start with "@parent", which the reply header already shows.
    const first = tokens[0]
    if (
      message.reply &&
      first?.kind === 'mention' &&
      first.login === message.reply.parentUserName.toLowerCase()
    ) {
      tokens.shift()
    }
    const badges: TwitchBadgeImage[] = []
    for (const badge of message.badges) {
      const key = `${badge.set}/${badge.version}`
      const image = room.badges?.get(key) ?? this.globalBadges?.get(key)
      if (image) badges.push(image)
    }
    return {
      kind: 'chat',
      id: message.id,
      message,
      tokens,
      badges,
      mentionsSelf: pinged && message.userName.toLowerCase() !== self,
      historical,
      deleted: message.deletedAt !== null,
      seq,
    }
  }

  private buildNoticeRow(room: Room, message: TwitchSystemMessage, seq: number): ChatNoticeRow {
    const tokens = message.details
      ? tokenizeMessage(
          message.details,
          message.detailsEmotes ?? [],
          room.catalog ?? this.globalCatalog,
          null,
          this.options.zeroWidth
        ).tokens
      : []
    return { kind: 'notice', id: message.id, message, tokens, seq }
  }

  private ingestMessage(message: TwitchChatMessage, historical: boolean) {
    const login = normalizeChannelLogin(message.channel)
    if (!this.channels.includes(login)) return
    const room = this.ensureRoom(login)
    if (room.ids.has(message.id)) return
    if (message.roomId && !room.roomId) this.setRoomId(room, message.roomId)

    const row = this.buildChatRow(room, message, historical, ++room.liveSeq)
    room.ids.add(row.id)
    this.observeChatters(room, message)
    room.pending.push(row)
    this.scheduleFlush()

    if (!historical && login !== this.activeChannel) {
      const current = this.meta.activity[login]
      const mentions = (current?.mentions ?? 0) + (row.mentionsSelf ? 1 : 0)
      if (!current?.unread || mentions !== current.mentions) {
        this.meta = {
          ...this.meta,
          activity: { ...this.meta.activity, [login]: { unread: true, mentions } },
        }
        this.metaDirty = true
      }
    }
  }

  private pushNotice(login: string, message: TwitchSystemMessage) {
    if (!this.channels.includes(login)) return
    const room = this.ensureRoom(login)
    if (room.ids.has(message.id)) return
    room.ids.add(message.id)
    room.pending.push(this.buildNoticeRow(room, message, ++room.liveSeq))
    this.scheduleFlush()
  }

  private markDeleted(login: string, match: (row: ChatMessageRow) => boolean) {
    const room = this.rooms.get(login)
    if (!room) return
    this.flushRoom(room)
    let changed = false
    const rows = room.rows.map((row) => {
      if (row.kind !== 'chat' || row.deleted || !match(row)) return row
      changed = true
      return { ...row, deleted: true }
    })
    if (changed) {
      room.rows = rows
      this.notifyRoom(room)
    }
  }

  // ---------- chatters ----------

  private observeChatters(room: Room, message: TwitchChatMessage) {
    const seenAt = timestampMs(message.receivedAt)
    this.observeChatter(room, message.userName, message.displayName, seenAt, message.flags)
    // Peepochat lists reply targets too, so they can be found while they lurk.
    if (message.reply?.parentUserName) {
      this.observeChatter(room, message.reply.parentUserName, message.reply.parentDisplayName, seenAt, null)
    }
  }

  private observeChatter(
    room: Room,
    userName: string,
    displayName: string,
    seenAt: number,
    flags: ChatterFlags | null
  ) {
    const login = userName.toLowerCase()
    if (!login) return
    const existing = room.chatters.get(login)
    if (existing) {
      // History can land after live messages; never move someone backwards.
      if (existing.lastSeenAt > seenAt) return
      room.chatters.delete(login)
    }
    room.chatters.set(login, {
      login,
      displayName: displayName.trim() || login,
      lastSeenAt: seenAt,
      isBroadcaster: flags ? flags.isBroadcaster : (existing?.isBroadcaster ?? false),
      isModerator: flags ? flags.isModerator : (existing?.isModerator ?? false),
      isVip: flags ? flags.isVip : (existing?.isVip ?? false),
    })
    if (room.chatters.size > CHATTER_CAP) {
      const oldest = room.chatters.keys().next().value
      if (oldest !== undefined) room.chatters.delete(oldest)
    }
    room.chatterList = null
    if (room.chatterListeners.size > 0) this.scheduleChatterNotify(room)
  }

  private scheduleChatterNotify(room: Room) {
    this.chatterDirty.add(room)
    if (this.chatterTimer) return
    this.chatterTimer = setTimeout(() => {
      this.chatterTimer = null
      const rooms = Array.from(this.chatterDirty)
      this.chatterDirty.clear()
      for (const dirty of rooms) {
        for (const listener of dirty.chatterListeners) listener()
      }
    }, CHATTER_NOTIFY_MS)
  }

  /** Re-tokenize rows after emotes or badges finish loading. */
  private rehydrate(room: Room) {
    this.flushRoom(room)
    if (room.rows.length === 0) return
    room.rows = room.rows.map((row) => {
      if (row.kind === 'chat') {
        const rebuilt = this.buildChatRow(room, row.message, row.historical, row.seq)
        return row.deleted ? { ...rebuilt, deleted: true } : rebuilt
      }
      return this.buildNoticeRow(room, row.message, row.seq)
    })
    this.notifyRoom(room)
  }

  // ---------- flushing ----------

  private scheduleFlush() {
    if (this.flushTimer) return
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null
      for (const room of this.rooms.values()) {
        if (room.pending.length > 0) {
          this.flushRoom(room)
          this.notifyRoom(room)
        }
      }
      if (this.metaDirty) {
        this.metaDirty = false
        for (const listener of this.metaListeners) listener()
      }
    }, FLUSH_INTERVAL_MS)
  }

  private flushRoom(room: Room) {
    if (room.pending.length === 0) return
    const incoming = room.pending.reverse()
    room.pending = []
    this.replaceRows(room, [...incoming, ...room.rows])
  }

  private replaceRows(room: Room, rows: ChatRow[]) {
    if (rows.length > this.maxRows) {
      for (const dropped of rows.slice(this.maxRows)) room.ids.delete(dropped.id)
      rows = rows.slice(0, this.maxRows)
    }
    room.rows = rows
  }

  private notifyRoom(room: Room) {
    for (const listener of room.listeners) listener()
  }

  private updateMeta(patch: Partial<ChatMeta>) {
    this.meta = { ...this.meta, ...patch }
    for (const listener of this.metaListeners) listener()
  }

  // ---------- live status ----------

  private restartLivePolling() {
    if (this.livePollTimer) clearInterval(this.livePollTimer)
    this.livePollTimer = null
    if (!this.account || this.channels.length === 0) return
    void this.pollLive()
    this.livePollTimer = setInterval(() => void this.pollLive(), LIVE_POLL_MS)
  }

  private async pollLive() {
    const account = this.account
    if (!account || this.channels.length === 0) return
    try {
      const streams = await fetchLiveStreams(this.channels, account.accessToken, account.clientId)
      const live: Record<string, TwitchLiveStream> = {}
      for (const stream of streams) live[stream.login] = stream
      this.updateMeta({ live })
    } catch {
      // Keep the last known state on network errors.
    }
  }
}

export const chatStore = new ChatStore()
