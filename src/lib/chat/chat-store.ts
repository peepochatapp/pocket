import {
  chatEvents,
  USERNAME_MENTION_RULE_ID,
  type ChatMentionEvent,
  type PingMatch,
} from '@/lib/chat/chat-events'
import {
  clearChatCache,
  deleteChannelCache,
  loadChannelCaches,
  saveChannelCache,
  type CachedItem,
  type ChannelCache,
} from '@/lib/chat/chat-cache'
import { textMentionsLogin, tokenizeMessage, type MessageToken } from '@/lib/chat/message-tokens'
import { devChatLogger } from '@/lib/dev-logger'
import {
  buildEmoteCatalog,
  fetchSevenTvEmoteSet,
  fetchSevenTvRoomEmotes,
  getSevenTvBinding,
  loadGlobalEmotes,
  loadRoomEmotes,
  mapSevenTv,
  reloadRoomEmotes,
  setCachedRoomEmotes,
  twitchEmoteUrl,
  type EmoteCatalog,
  type EmoteEntry,
  type ProviderEmotes,
} from '@/lib/emotes/emotes'
import {
  SevenTvEventClient,
  type SevenTvEmoteSetUpdate,
  type SevenTvUserEmoteSetChange,
} from '@/lib/emotes/seventv-events'
import {
  loadMemberBadges,
  MEMBER_BADGES_REFRESH_MS,
  type MemberBadge,
} from '@/lib/rcw/member-badges'
import {
  formatSharedChatNotice,
  participantKey,
  SHARED_CHAT_ENDED_NOTICE,
} from '@/lib/chat/shared-chat'
import { DEFAULT_CHEERMOTES, fetchCheermotes, type CheermoteCatalog } from '@/lib/twitch/cheermotes'
import type { SelfChannelRole } from '@/lib/chat/moderation'
import {
  describeChatModeChanges,
  formatChatModesSummary,
  mergeChatModes,
  MODE_CHANGE_NOTICE_IDS,
  type ChatModes,
} from '@/lib/chat/room-modes'
import {
  ChatRateLimiter,
  classifySendBlock,
  isSendRejection,
  RATE_LIMIT_MESSAGES,
  SELF_BAN_MESSAGE,
  selfTimeoutMessage,
  type SendBlock,
} from '@/lib/chat/send-rules'
import type { PingRule, TwitchAccount } from '@/lib/peepochat/config'
import {
  fetchChannelBadges,
  fetchGlobalBadges,
  fetchLiveStreams,
  fetchSharedChatSession,
  fetchTwitchUsersById,
  fetchChannelFollowerEmotes,
  fetchUserEmotes,
  type TwitchBadgeImage,
  type TwitchBadgeMap,
  type TwitchLiveStream,
  type TwitchUserEmote,
} from '@/lib/twitch/twitch-api'
import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'
import {
  createClearChatModActionMessage,
  EMPTY_SYSTEM_MESSAGE_META,
  isAnonymousBanTimeoutSystemMessage,
  TwitchChatClient,
  type TwitchChatEvent,
  type TwitchChatMessage,
  type TwitchChatModesPatch,
  type TwitchSystemMessage,
} from '@/lib/twitch/twitch-chat'
import {
  fetchRecentMessages,
  RECENT_MESSAGES_ERROR_TEXT,
  RECENT_MESSAGES_UNAVAILABLE_TEXT,
} from '@/lib/twitch/recent-messages'
import {
  automodHeldId,
  OWN_HELD_NOTICE,
  ownHeldNoticeId,
  ownHeldResultMessage,
  parseAutomodHold,
  parseAutomodUpdate,
  parseOwnHeldMessage,
  type AutomodHeldMessage,
  type AutomodHeldStatus,
} from '@/lib/twitch/eventsub/automod'
import { EventSubClient, type EventSubNotification } from '@/lib/twitch/eventsub/client'
import {
  parseChannelModerate,
  parseSuspiciousMessage,
  parseSuspiciousUpdate,
  type SuspiciousStatus,
} from '@/lib/twitch/eventsub/moderate'
import { extractModerateTargetNames } from '@/lib/twitch/eventsub/parse'
import { buildEventSubSubscriptions } from '@/lib/twitch/eventsub/subscriptions'
import { blockedUsers } from '@/lib/twitch/blocked-users'

export type ChatMessageRow = {
  kind: 'chat'
  id: string
  message: TwitchChatMessage
  tokens: MessageToken[]
  badges: TwitchBadgeImage[]
  source: SourceChannel | null
  memberBadge: MemberBadge | null
  mentionsSelf: boolean
  historical: boolean
  deleted: boolean
  seq: number
  suspicious?: SuspiciousStatus
  unprepared?: true
}

export type ChatAutomodRow = {
  kind: 'automod'
  id: string
  message: AutomodHeldMessage
  tokens: MessageToken[]
  badges: TwitchBadgeImage[]
  seq: number
  unprepared?: true
}

export type ChatNoticeRow = {
  kind: 'notice'
  id: string
  message: TwitchSystemMessage
  tokens: MessageToken[]
  badges: TwitchBadgeImage[]
  seq: number
  unprepared?: true
}

export type SourceChannel = {
  login: string
  displayName: string
  avatarUrl: string
}

export type ChatRow = ChatMessageRow | ChatNoticeRow | ChatAutomodRow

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
}

export type ChatMeta = {
  connected: boolean
  hasConnected: boolean
  activity: Record<string, ChannelActivity>
  live: Record<string, TwitchLiveStream>
  liveChecked: Record<string, true>
  roles: Record<string, SelfChannelRole>
  modes: Record<string, ChatModes>
  authError: string | null
}

export type ComposerNotice = { id: string; message: string }

export type ComposerState = {
  notices: ComposerNotice[]
  block: SendBlock | null
}

export type SendFailure = 'empty' | 'not_connected' | 'too_fast' | 'too_many' | 'blocked'

export type SendResult = { ok: true } | { ok: false; reason: SendFailure; message: string }

export type SendOutcome =
  | { type: 'echo'; channel: string; text: string; isAction: boolean }
  | { type: 'rejected'; channel: string; message: string }

type Room = {
  login: string
  roomId: string | null
  rows: ChatRow[]
  pending: ChatRow[]
  ids: Set<string>
  clearedIds: Set<string> | null
  dirty: boolean
  roomEmotes: ProviderEmotes | null
  catalog: EmoteCatalog | null
  badges: TwitchBadgeMap | null
  cheermotes: CheermoteCatalog | null
  sevenTvSubscription: { emoteSetId: string; userId: string } | null
  sharedChat: { sessionId: string; key: string } | null | undefined
  sharedChatCheckedAt: number
  historyRequested: boolean
  historyLoading: boolean
  historyFilledAt: number
  restoredFromCache: boolean
  historyNoticeShown: boolean
  cacheDirty: boolean
  notifyPending: boolean
  unprepared: 'none' | 'some' | 'all'
  chatters: Map<string, ChannelChatter>
  chatterList: ChannelChatter[] | null
  reloadingEmotes: boolean
  modes: ChatModes | null
  composer: ComposerState
  blockTimer: ReturnType<typeof setTimeout> | null
  dataRoomId: string | null
  reconnectGap: { after: number | null } | null
  liveSeq: number
  historySeq: number
}

const NO_FOLLOWER_EMOTES: readonly EmoteEntry[] = []

export type ChatStoreOptions = {
  recentMessages: boolean
  clearChat: boolean
  providers: { bttv: boolean; ffz: boolean; '7tv': boolean }
  zeroWidth: boolean
  showUnlisted: boolean
  liveEmoteUpdates: boolean
  mentionPings: boolean
  pingRules: PingRule[]
  showSuspiciousActivity: boolean
  hideBlockedUsers: boolean
  pollLiveInBackground: boolean
  flushIntervalMs: number
  sevenTvBackgroundPauseMs: number | null
}

const DEFAULT_OPTIONS: ChatStoreOptions = {
  recentMessages: true,
  clearChat: true,
  providers: { bttv: true, ffz: true, '7tv': true },
  zeroWidth: true,
  showUnlisted: true,
  liveEmoteUpdates: true,
  mentionPings: true,
  pingRules: [],
  showSuspiciousActivity: true,
  hideBlockedUsers: true,
  pollLiveInBackground: true,
  flushIntervalMs: 100,
  sevenTvBackgroundPauseMs: null,
}

type CompiledPingRule = { id: string; pattern: string; regex: RegExp; notify: boolean }

function compilePingRules(rules: PingRule[]): CompiledPingRule[] {
  return rules.flatMap((rule) => {
    const pattern = rule.pattern.trim()
    if (!rule.enabled || !pattern) return []
    try {
      return [{ id: rule.id, pattern, regex: new RegExp(pattern, 'i'), notify: rule.notify }]
    } catch {
      return []
    }
  })
}

type ChatterFlags = Pick<ChannelChatter, 'isBroadcaster' | 'isModerator' | 'isVip'>

const LIVE_POLL_MS = 60_000
const PUMP_INTERVAL_MS = 5_000
const PUMP_THROTTLE_MS = 1_000
const REHYDRATE_DELAY_MS = 100
const FOREGROUND_HEARTBEAT_MS = 5_000
const BACKGROUND_HEARTBEAT_MS = 120_000
const FOREGROUND_SAVE_MS = 5 * 60_000
const BACKGROUND_SAVE_MS = 2 * 60_000
const LIVE_STALE_MS = 30_000
const HISTORY_LIMIT = 150
const GAP_FILL_LIMIT = 100
const GAP_FILL_MIN_INTERVAL_MS = 20_000
const HISTORY_CONCURRENCY = 3
const ROOM_DATA_CONCURRENCY = 2
const LOAD_SLOT_TIMEOUT_MS = 30_000
const QUEUED_SEND_MS = 30_000
const MAX_QUEUED_SENDS = 5
const EMPTY_ROWS: ChatRow[] = []
const EMPTY_CHATTERS: ChannelChatter[] = []
const CHATTER_CAP = 2000
const CHATTER_NOTIFY_MS = 1000
const PROVIDER_NAMES = { '7tv': '7TV', bttv: 'BTTV', ffz: 'FFZ' } as const
const EMPTY_COMPOSER: ComposerState = { notices: [], block: null }
const PENDING_SEND_MS = 5_000
const SHARED_CHAT_POLL_MS = 60_000
const MOD_ACTION_DEDUPE_MS = 10_000
const CLEARED_ID_CAP = 500
const AUTH_FAILED_MESSAGE = 'Your Twitch login has expired. Sign in again to chat.'
const AUTH_NOTICE_ID = 'auth-failed'

function timestampMs(value: string) {
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : Date.now()
}

type LoadSlot = { room: Room; startedAt: number }

type QueuedSend = {
  channel: string
  body: string
  isAction: boolean
  replyParentMessageId: string | null
  at: number
}

function rowTime(row: ChatRow) {
  return timestampMs(row.message.receivedAt)
}

function sameRowData(a: unknown, b: unknown, depth = 0): boolean {
  if (a === b) return true
  if (depth > 5 || typeof a !== 'object' || typeof b !== 'object' || a === null || b === null)
    return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    for (let index = 0; index < a.length; index += 1) {
      if (!sameRowData(a[index], b[index], depth + 1)) return false
    }
    return true
  }
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  for (const key of keys) {
    if (
      !sameRowData(
        (a as Record<string, unknown>)[key],
        (b as Record<string, unknown>)[key],
        depth + 1,
      )
    )
      return false
  }
  return true
}

function mergeNewestFirst(existing: ChatRow[], incoming: ChatRow[]): ChatRow[] {
  const merged: ChatRow[] = []
  let i = 0
  let j = 0
  let existingTime = existing.length > 0 ? rowTime(existing[0]!) : 0
  let incomingTime = incoming.length > 0 ? rowTime(incoming[0]!) : 0
  while (i < existing.length && j < incoming.length) {
    if (incomingTime > existingTime) {
      merged.push(incoming[j++]!)
      if (j < incoming.length) incomingTime = rowTime(incoming[j]!)
    } else {
      merged.push(existing[i++]!)
      if (i < existing.length) existingTime = rowTime(existing[i]!)
    }
  }
  while (i < existing.length) merged.push(existing[i++]!)
  while (j < incoming.length) merged.push(incoming[j++]!)
  return merged
}

function systemNotice(
  channel: string,
  text: string,
  level: TwitchSystemMessage['level'] = 'info',
): TwitchSystemMessage {
  return {
    id: `${channel}:local:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
    channel,
    roomId: null,
    text,
    headline: text,
    details: null,
    receivedAt: new Date().toISOString(),
    event: 'notice',
    level,
    accentColor: null,
    ...EMPTY_SYSTEM_MESSAGE_META,
  }
}

function addListener(map: Map<string, Set<() => void>>, login: string, listener: () => void) {
  const set = map.get(login) ?? new Set<() => void>()
  map.set(login, set)
  set.add(listener)
  return () => {
    set.delete(listener)
    if (set.size === 0 && map.get(login) === set) map.delete(login)
  }
}

function notifyListeners(map: Map<string, Set<() => void>>, login: string) {
  const set = map.get(login)
  if (!set) return
  for (const listener of set) listener()
}

function sameStream(a: TwitchLiveStream, b: TwitchLiveStream | undefined) {
  return (
    b !== undefined &&
    a.viewerCount === b.viewerCount &&
    a.startedAt === b.startedAt &&
    a.title === b.title &&
    a.gameName === b.gameName
  )
}

function sameEmotes(a: EmoteEntry[], b: EmoteEntry[]) {
  if (a.length !== b.length) return false
  return a.every(
    (emote, index) =>
      emote.id === b[index]!.id && emote.code === b[index]!.code && emote.url === b[index]!.url,
  )
}

function sameMemberBadges(a: Map<string, MemberBadge>, b: Map<string, MemberBadge>) {
  if (a.size !== b.size) return false
  for (const [userId, badge] of a) {
    const other = b.get(userId)
    if (!other || other.title !== badge.title || other.url !== badge.url) return false
  }
  return true
}

class ChatStore {
  private rooms = new Map<string, Room>()
  private historySlots = new Set<LoadSlot>()
  private roomDataSlots = new Set<LoadSlot>()
  private loadsScheduled = false
  private channels: string[] = []
  private activeChannels: readonly string[] = []
  private account: TwitchAccount | null = null
  private maxRows = 200
  private options = DEFAULT_OPTIONS
  private pingRules: CompiledPingRule[] = []

  private reader: TwitchChatClient | null = null
  private sender: TwitchChatClient | null = null
  private senderToken: string | null = null

  private globalEmotes: ProviderEmotes | null = null
  private globalCatalog: EmoteCatalog | null = null
  private globalBadges: TwitchBadgeMap | null = null
  private globalBadgesFor: string | null = null
  private userEmotes: EmoteEntry[] | null = null
  private userEmotesLoad: Promise<EmoteEntry[]> | null = null
  private userEmotesFor: string | null = null
  private userEmotesGen = 0
  private userEmoteListeners = new Set<() => void>()
  private followerEmotes = new Map<string, EmoteEntry[]>()
  private followerEmoteLoads = new Map<string, Promise<void>>()
  private userEmotesFailures = 0
  private userEmotesRetry: ReturnType<typeof setTimeout> | null = null

  private sourceBadges = new Map<string, TwitchBadgeMap | 'loading'>()
  private sourceProfiles = new Map<string, SourceChannel>()
  private sourceProfileFetches = new Set<string>()
  private memberBadges = new Map<string, MemberBadge>()
  private memberBadgesAt = 0
  private memberBadgesLoading = false
  private sevenTv = new SevenTvEventClient()
  private eventSub = new EventSubClient((notification) => this.handleEventSub(notification))

  private flushTimer: ReturnType<typeof setTimeout> | null = null
  private chatterTimer: ReturnType<typeof setTimeout> | null = null
  private chatterDirty = new Set<Room>()
  private rehydrateTimer: ReturnType<typeof setTimeout> | null = null
  private staleRooms = new Set<Room>()
  private pumpTimer: ReturnType<typeof setInterval> | null = null
  private lastPumpAt = 0

  private foreground = true
  private hiddenAt = 0

  private lastLivePollAt = 0
  private livePolling = false

  private cached: Map<string, ChannelCache> | null = null
  private cacheLoad: Promise<void> | null = null
  private lastSaveAt = Date.now()
  private saveQueue: string[] = []
  private readerHasConnected = false

  private rateLimiter = new ChatRateLimiter()
  private pendingSend: { channel: string; at: number } | null = null
  private queuedSends: QueuedSend[] = []
  private outcomeListeners = new Set<(outcome: SendOutcome) => void>()

  private meta: ChatMeta = {
    connected: false,
    hasConnected: false,
    activity: {},
    live: {},
    liveChecked: {},
    roles: {},
    modes: {},
    authError: null,
  }
  private metaDirty = false
  private metaListeners = new Set<() => void>()

  private roomListeners = new Map<string, Set<() => void>>()
  private chatterListeners = new Map<string, Set<() => void>>()
  private composerListeners = new Map<string, Set<() => void>>()
  private catalogListeners = new Map<string, Set<() => void>>()
  private preparing: Room | null = null
  private blockedUnsubscribe: (() => void) | null = null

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
    this.pumpTimer ??= setInterval(() => this.pump(), PUMP_INTERVAL_MS)
    this.blockedUnsubscribe ??= blockedUsers.subscribe(() => {
      if (!this.options.hideBlockedUsers) return
      for (const room of this.rooms.values()) this.rehydrate(room)
    })
  }

  private setOptions(options: ChatStoreOptions) {
    const previous = this.options
    this.options = options
    const providersChanged =
      previous.providers.bttv !== options.providers.bttv ||
      previous.providers.ffz !== options.providers.ffz ||
      previous.providers['7tv'] !== options.providers['7tv'] ||
      previous.showUnlisted !== options.showUnlisted
    if (providersChanged || previous.liveEmoteUpdates !== options.liveEmoteUpdates) {
      for (const room of this.rooms.values()) this.syncSevenTv(room)
    }
    if (previous.showSuspiciousActivity !== options.showSuspiciousActivity) this.syncEventSub()
    const pingsChanged =
      previous.mentionPings !== options.mentionPings ||
      previous.pingRules !== options.pingRules ||
      previous.hideBlockedUsers !== options.hideBlockedUsers
    if (pingsChanged) this.pingRules = compilePingRules(options.pingRules)
    if (options.recentMessages && !previous.recentMessages) this.scheduleLoads()
    if (!options.recentMessages) {
      for (const room of this.rooms.values()) room.reconnectGap = null
    }
    if (!providersChanged && !pingsChanged && previous.zeroWidth === options.zeroWidth) return

    if (providersChanged) {
      this.setGlobalCatalog(this.globalEmotes ? this.buildCatalog(null) : null)
      for (const room of this.rooms.values())
        this.setCatalog(room, this.buildCatalog(room.roomEmotes))
    }
    for (const room of this.rooms.values()) this.rehydrate(room)
  }

  private filterProviders(emotes: ProviderEmotes | null): ProviderEmotes | null {
    if (!emotes) return null
    const { providers } = this.options
    const { showUnlisted } = this.options
    return {
      '7tv': !providers['7tv']
        ? []
        : showUnlisted
          ? emotes['7tv']
          : emotes['7tv'].filter((emote) => emote.listed !== false),
      bttv: providers.bttv ? emotes.bttv : [],
      ffz: providers.ffz ? emotes.ffz : [],
    }
  }

  private buildCatalog(roomEmotes: ProviderEmotes | null): EmoteCatalog {
    return buildEmoteCatalog(
      this.filterProviders(roomEmotes),
      this.filterProviders(this.globalEmotes),
    )
  }

  disconnect() {
    this.setAccount(null)
    this.setChannels([])
    this.queuedSends = []
    this.cancelRehydrate()
  }

  signOut() {
    this.disconnect()
    this.cached = new Map()
    clearChatCache()
  }

  suspend() {
    this.saveCache(true)
    this.reader?.close()
    this.sender?.close()
    this.eventSub.disconnect()
    if (this.meta.connected) this.updateMeta({ connected: false })
  }

  private ensureClients() {
    if (this.reader) return
    this.reader = new TwitchChatClient((event) => this.handleReaderEvent(event), 'read')
    this.sender = new TwitchChatClient((event) => this.handleSenderEvent(event), 'send')
    const heartbeat = this.foreground ? FOREGROUND_HEARTBEAT_MS : BACKGROUND_HEARTBEAT_MS
    this.reader.setHeartbeatInterval(heartbeat)
    this.sender.setHeartbeatInterval(heartbeat)
    this.sevenTv.setHandlers({
      onEmoteSetUpdate: (event) => this.applySevenTvUpdate(event),
      onUserEmoteSetChange: (event) => void this.applySevenTvSetChange(event),
    })
    this.refreshMemberBadges()
    void loadGlobalEmotes().then((emotes) => {
      this.globalEmotes = emotes
      this.setGlobalCatalog(this.buildCatalog(null))
      for (const room of this.rooms.values()) {
        this.setCatalog(room, this.buildCatalog(room.roomEmotes))
        this.rehydrate(room)
      }
    })
  }

  private setAccount(account: TwitchAccount | null) {
    const previousLogin = this.account?.login ?? null
    this.account = account
    blockedUsers.setAccount(account)
    const token = account?.accessToken ?? null

    if (token !== this.senderToken) {
      this.senderToken = token
      this.sender?.close()
      this.clearAuthError()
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
        if (!room.roomId || room.dataRoomId !== room.roomId) continue
        if (!room.badges) this.loadChannelBadges(room)
        if (!room.cheermotes) this.loadCheermotes(room)
        if (room.sharedChat === undefined) void this.checkSharedChat(room, 'join')
      }
    }

    if (!account) {
      this.sourceBadges.clear()
      this.globalBadgesFor = null
    }
    if (this.userEmotesFor !== (account?.id ?? null)) this.resetUserEmotes(account?.id ?? null)

    if (previousLogin !== (account?.login ?? null)) {
      if (Object.keys(this.meta.liveChecked).length > 0) this.updateMeta({ liveChecked: {} })
      this.restartLivePolling()
      for (const room of this.rooms.values()) this.rehydrate(room)
    }
    this.syncEventSub()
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
      const room = this.rooms.get(login)
      if (room?.blockTimer) clearTimeout(room.blockTimer)
      if (room) this.unsubscribeSevenTv(room)
      this.rooms.delete(login)
      deleteChannelCache(login)
      if (room) {
        notifyListeners(this.roomListeners, login)
        notifyListeners(this.chatterListeners, login)
        notifyListeners(this.composerListeners, login)
        notifyListeners(this.catalogListeners, login)
      }
      if (
        this.meta.activity[login] ||
        this.meta.live[login] ||
        this.meta.liveChecked[login] ||
        this.meta.roles[login] ||
        this.meta.modes[login]
      ) {
        const { [login]: _activity, ...activity } = this.meta.activity
        const { [login]: _live, ...live } = this.meta.live
        const { [login]: _checked, ...liveChecked } = this.meta.liveChecked
        const { [login]: _role, ...roles } = this.meta.roles
        const { [login]: _modes, ...modes } = this.meta.modes
        this.updateMeta({ activity, live, liveChecked, roles, modes })
      }
    }

    for (const login of next) this.ensureRoom(login)
    this.scheduleLoads()
    this.dropUnusedCache()
    if (this.meta.authError) {
      for (const login of added)
        this.pushComposerNotice(login, { id: AUTH_NOTICE_ID, message: this.meta.authError })
    }

    if (next.length === 0) {
      this.reader?.close()
      this.readerHasConnected = false
      this.updateMeta({ connected: false })
    } else {
      this.reader?.setChannels(next)
    }
    this.restartLivePolling()
    this.syncEventSub()
  }

  setActiveChannels(logins: readonly string[]) {
    this.activeChannels = logins.map(normalizeChannelLogin).filter(Boolean)
    this.drainLoads()
    if (this.foreground) this.markActiveRead()
  }

  isChannelVisible(login: string) {
    return this.foreground && this.activeChannels.includes(login)
  }

  private markActiveRead() {
    for (const login of this.activeChannels) this.markRead(login)
  }

  markRead(login: string) {
    const normalized = normalizeChannelLogin(login)
    if (!normalized) return
    chatEvents.emit('read', { channel: normalized })
    if (this.meta.activity[normalized]?.unread) {
      this.updateMeta({
        activity: {
          ...this.meta.activity,
          [normalized]: { unread: false },
        },
      })
    }
  }

  setForeground(active: boolean) {
    const now = Date.now()
    const changed = active !== this.foreground
    this.foreground = active
    const heartbeat = active ? FOREGROUND_HEARTBEAT_MS : BACKGROUND_HEARTBEAT_MS
    this.reader?.setHeartbeatInterval(heartbeat)
    this.sender?.setHeartbeatInterval(heartbeat)

    if (!active) {
      if (changed) this.hiddenAt = now
      this.runRehydrate()
      this.flushAll()
      this.saveCache(true)
      return
    }

    if (changed) {
      this.flushAll()
      for (const room of this.rooms.values()) {
        if (!room.notifyPending) continue
        room.notifyPending = false
        this.notifyRoom(room)
      }
      if (this.metaDirty) {
        this.metaDirty = false
        for (const listener of this.metaListeners) listener()
      }
    }
    if (changed) this.markActiveRead()
    this.reconnectIfNecessary()
    if (changed) {
      if (this.sevenTv.resume()) this.catchUpSevenTv()
      else this.sevenTv.ensureAlive()
      this.eventSub.resume()
    }
    if (now - this.lastLivePollAt > LIVE_STALE_MS) void this.pollLive()
    devChatLogger.debug('background:resume', {
      awayMs: changed && this.hiddenAt ? now - this.hiddenAt : 0,
    })
  }

  private reconnectIfNecessary() {
    const reader = this.reader
    const sender = this.sender
    if (reader && this.channels.length > 0) {
      if (reader.isSessionOpen) reader.verifyConnection()
      else reader.setChannels(this.channels)
    }
    if (sender && this.senderToken && this.account) {
      if (sender.isSessionOpen) sender.verifyConnection()
      else sender.openSendSession({ accessToken: this.senderToken, nick: this.account.login })
    }
  }

  /**
   * Does whatever is due: heartbeats, reconnects, flushing, live polling and
   * saving. JS timers stop in the background on Android, so this runs from a
   * timer while visible and from the native service's tick (and incoming
   * chat) while hidden.
   */
  pump(now = Date.now()) {
    this.lastPumpAt = now
    this.reader?.pump(now)
    this.sender?.pump(now)
    this.eventSub.pump(now)
    this.flushAll()
    this.expireQueuedSends(now)
    this.drainLoads(now)
    if (
      this.account &&
      this.channels.length > 0 &&
      (this.foreground || this.options.pollLiveInBackground) &&
      now - this.lastLivePollAt >= LIVE_POLL_MS
    ) {
      void this.pollLive()
    }
    if (this.foreground) {
      if (now - this.lastSaveAt >= FOREGROUND_SAVE_MS) {
        this.lastSaveAt = now
        this.saveQueue = [...this.channels]
      }
      this.saveNextQueued(now)
    } else if (now - this.lastSaveAt >= BACKGROUND_SAVE_MS) {
      this.saveCache(false)
    }
    if (!this.foreground) this.maybePauseSevenTv(now)
    if (this.foreground) {
      for (const login of this.activeChannels) {
        const active = this.rooms.get(login)
        if (active?.roomId && now - active.sharedChatCheckedAt >= SHARED_CHAT_POLL_MS) {
          void this.checkSharedChat(active, 'refresh')
        }
      }
      if (now - this.memberBadgesAt >= MEMBER_BADGES_REFRESH_MS) this.refreshMemberBadges()
    }
  }

  private maybePump() {
    const now = Date.now()
    if (now - this.lastPumpAt >= PUMP_THROTTLE_MS) this.pump(now)
  }

  subscribeRoom = (login: string, listener: () => void) => {
    const channel = normalizeChannelLogin(login)
    const room = this.rooms.get(channel)
    if (room) this.flushRoom(room)
    const unsubscribe = addListener(this.roomListeners, channel, listener)
    if (room?.dirty) this.scheduleFlush(room)
    return () => {
      unsubscribe()
      const current = this.rooms.get(channel)
      if (current && !this.isWatched(current)) this.staleRooms.delete(current)
    }
  }

  getRows = (login: string): ChatRow[] => {
    const room = this.rooms.get(normalizeChannelLogin(login))
    if (!room) return EMPTY_ROWS
    if (!this.isWatched(room)) this.flushRoom(room)
    const scheduled = this.staleRooms.has(room) && this.isWatched(room)
    if (this.foreground && room.unprepared !== 'none' && !scheduled) {
      this.staleRooms.delete(room)
      this.prepareRows(room)
    }
    return room.rows
  }

  subscribeMeta = (listener: () => void) => {
    this.metaListeners.add(listener)
    return () => {
      this.metaListeners.delete(listener)
    }
  }

  getMeta = () => this.meta

  subscribeChatters = (login: string, listener: () => void) =>
    addListener(this.chatterListeners, normalizeChannelLogin(login), listener)

  getChatters = (login: string): ChannelChatter[] => {
    const room = this.rooms.get(normalizeChannelLogin(login))
    if (!room || room.chatters.size === 0) return EMPTY_CHATTERS
    room.chatterList ??= Array.from(room.chatters.values())
    return room.chatterList
  }

  subscribeComposer = (login: string, listener: () => void) =>
    addListener(this.composerListeners, normalizeChannelLogin(login), listener)

  subscribeEmoteCatalog = (login: string, listener: () => void) =>
    addListener(this.catalogListeners, normalizeChannelLogin(login), listener)

  subscribeUserEmotes = (listener: () => void) => {
    this.userEmoteListeners.add(listener)
    return () => {
      this.userEmoteListeners.delete(listener)
    }
  }

  getUserEmotes = (): readonly EmoteEntry[] | null => this.userEmotes

  getFollowerEmotes = (login: string): readonly EmoteEntry[] => {
    const roomId = this.getRoomId(login)
    return (roomId && this.followerEmotes.get(roomId)) || NO_FOLLOWER_EMOTES
  }

  loadFollowerEmotes(login: string): Promise<void> {
    const account = this.account
    const roomId = this.getRoomId(login)
    if (!account || !roomId) return Promise.resolve()
    if (this.userEmotesFor !== account.id) this.resetUserEmotes(account.id)
    if (this.followerEmotes.has(roomId)) return Promise.resolve()
    const pending = this.followerEmoteLoads.get(roomId)
    if (pending) return pending

    const generation = this.userEmotesGen
    const load = fetchChannelFollowerEmotes(
      roomId,
      account.id,
      account.accessToken,
      account.clientId,
    )
      .then((emotes) => {
        if (generation !== this.userEmotesGen) return
        this.followerEmotes.set(
          roomId,
          emotes.map((emote) => ({
            id: emote.id,
            code: emote.name,
            provider: 'twitch' as const,
            url: twitchEmoteUrl(emote.id, emote.animated),
            aspect: 1,
            ownerId: emote.ownerId,
            emoteType: emote.emoteType,
          })),
        )
        for (const listener of this.userEmoteListeners) listener()
      })
      .catch(() => {})
      .finally(() => {
        if (this.followerEmoteLoads.get(roomId) === load) this.followerEmoteLoads.delete(roomId)
      })
    this.followerEmoteLoads.set(roomId, load)
    return load
  }

  getComposerState = (login: string): ComposerState =>
    this.rooms.get(normalizeChannelLogin(login))?.composer ?? EMPTY_COMPOSER

  pushComposerNotice(login: string, notice: ComposerNotice) {
    const channel = normalizeChannelLogin(login)
    if (!this.channels.includes(channel)) return
    const room = this.ensureRoom(channel)
    const notices = room.composer.notices.filter((entry) => entry.id !== notice.id)
    this.setComposer(room, { ...room.composer, notices: [...notices, notice] })
  }

  dismissComposerNotice(login: string, id: string) {
    const room = this.rooms.get(normalizeChannelLogin(login))
    if (!room?.composer.notices.some((entry) => entry.id === id)) return
    this.setComposer(room, {
      ...room.composer,
      notices: room.composer.notices.filter((entry) => entry.id !== id),
    })
  }

  onSendOutcome(listener: (outcome: SendOutcome) => void) {
    this.outcomeListeners.add(listener)
    return () => {
      this.outcomeListeners.delete(listener)
    }
  }

  pushLocalNotice(login: string, text: string, level: TwitchSystemMessage['level'] = 'info') {
    const channel = normalizeChannelLogin(login)
    this.pushNotice(channel, systemNotice(channel, text, level))
  }

  async reloadEmotes(login: string): Promise<void> {
    const room = this.rooms.get(normalizeChannelLogin(login))
    if (!room || room.reloadingEmotes) return
    if (!room.roomId) {
      this.pushNotice(
        room.login,
        systemNotice(room.login, 'Emotes can be reloaded once chat has connected.'),
      )
      return
    }

    room.reloadingEmotes = true
    this.resetUserEmotes(this.account?.id ?? null)
    if (this.userEmoteListeners.size > 0) void this.loadUserEmotes()
    try {
      const { emotes, failed } = await reloadRoomEmotes(room.roomId, room.login, room.roomEmotes)
      if (this.rooms.get(room.login) !== room) return
      room.roomEmotes = emotes
      this.setCatalog(room, this.buildCatalog(emotes))
      this.rehydrate(room)
      this.syncSevenTv(room)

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

  getEmoteCatalog(login: string): EmoteCatalog | null {
    return this.rooms.get(normalizeChannelLogin(login))?.catalog ?? this.globalCatalog
  }

  getChannelEmotes(login: string): ProviderEmotes | null {
    return this.filterProviders(this.rooms.get(normalizeChannelLogin(login))?.roomEmotes ?? null)
  }

  getEnabledProviders(): Readonly<ChatStoreOptions['providers']> {
    return this.options.providers
  }

  getGlobalEmotes(): ProviderEmotes | null {
    return this.filterProviders(this.globalEmotes)
  }

  loadUserEmotes(): Promise<EmoteEntry[]> {
    const account = this.account
    if (!account) return Promise.resolve([])
    if (this.userEmotesFor !== account.id) this.resetUserEmotes(account.id)
    this.userEmotesLoad ??= this.fetchUserEmoteEntries(account)
    return this.userEmotesLoad
  }

  private async fetchUserEmoteEntries(account: TwitchAccount): Promise<EmoteEntry[]> {
    const generation = this.userEmotesGen
    const current = () => generation === this.userEmotesGen
    const known = new Map((this.userEmotes ?? []).map((entry) => [entry.id, entry]))
    const toEntries = (emotes: TwitchUserEmote[]): EmoteEntry[] =>
      emotes.map((emote) => {
        let entry = known.get(emote.id)
        if (!entry) {
          entry = {
            id: emote.id,
            code: emote.name,
            provider: 'twitch' as const,
            url: twitchEmoteUrl(emote.id, emote.animated),
            aspect: 1,
            ownerId: emote.ownerId,
            emoteType: emote.emoteType,
          }
          known.set(emote.id, entry)
        }
        return entry
      })
    try {
      const emotes = await fetchUserEmotes(
        account.id,
        account.accessToken,
        account.clientId,
        (soFar) => {
          if (current() && soFar.length >= (this.userEmotes?.length ?? 0))
            this.setUserEmotes(toEntries(soFar))
        },
      )
      if (!current()) return []
      const entries = toEntries(emotes)
      this.userEmotesFailures = 0
      this.setUserEmotes(entries)
      return entries
    } catch {
      if (!current()) return []
      this.userEmotesLoad = null
      this.scheduleUserEmotesRetry()
      return this.userEmotes ?? []
    }
  }

  private scheduleUserEmotesRetry() {
    if (this.userEmotesRetry) return
    const delay = Math.min(5_000 * 2 ** this.userEmotesFailures, 5 * 60_000)
    this.userEmotesFailures += 1
    this.userEmotesRetry = setTimeout(() => {
      this.userEmotesRetry = null
      if (this.userEmoteListeners.size > 0) void this.loadUserEmotes()
    }, delay)
  }

  private setUserEmotes(emotes: EmoteEntry[] | null) {
    this.userEmotes = emotes
    for (const listener of this.userEmoteListeners) listener()
  }

  private resetUserEmotes(accountId: string | null) {
    this.userEmotesGen += 1
    this.userEmotesFor = accountId
    this.userEmotesLoad = null
    this.userEmotesFailures = 0
    if (this.userEmotesRetry) clearTimeout(this.userEmotesRetry)
    this.userEmotesRetry = null
    this.followerEmoteLoads.clear()
    const hadFollowerEmotes = this.followerEmotes.size > 0
    this.followerEmotes.clear()
    if (this.userEmotes !== null) this.setUserEmotes(null)
    else if (hadFollowerEmotes) for (const listener of this.userEmoteListeners) listener()
  }

  send(
    login: string,
    text: string,
    options: { isAction?: boolean; replyParentMessageId?: string | null } = {},
  ): SendResult {
    const channel = normalizeChannelLogin(login)
    const body = text.replace(/\r?\n/g, ' ').trim()
    if (!channel || !body) return { ok: false, reason: 'empty', message: '' }

    const notConnected: SendResult = {
      ok: false,
      reason: 'not_connected',
      message: 'Not connected to Twitch yet. Try again in a moment.',
    }
    const sender = this.sender
    if (!sender) return notConnected
    if (this.meta.authError)
      return { ok: false, reason: 'not_connected', message: this.meta.authError }

    const block = this.getComposerState(channel).block
    if (block?.kind === 'ban') return { ok: false, reason: 'blocked', message: block.message }

    const limit = this.rateLimiter.check(channel, this.isPrivileged(channel))
    if (limit !== 'ok') return { ok: false, reason: limit, message: RATE_LIMIT_MESSAGES[limit] }

    const queued: QueuedSend = {
      channel,
      body,
      isAction: options.isAction ?? false,
      replyParentMessageId: options.replyParentMessageId ?? null,
      at: Date.now(),
    }

    // Reconnecting, or checking the socket after coming back from the
    // background: hold the message and send it once the connection is
    // known to be alive, rather than lose it on a dead socket.
    if (!sender.isReady || sender.isVerifying) {
      if (!sender.isSessionOpen || this.queuedSends.length >= MAX_QUEUED_SENDS) return notConnected
      this.queuedSends.push(queued)
      this.rateLimiter.record(channel)
      if (!sender.isConnected) sender.verifyConnection()
      return { ok: true }
    }

    if (!this.transmit(queued)) return notConnected
    this.rateLimiter.record(channel)
    return { ok: true }
  }

  private transmit(send: QueuedSend): boolean {
    const sent = this.sender?.sendMessage(send.channel, send.body, {
      isAction: send.isAction,
      replyParentMessageId: send.replyParentMessageId,
    })
    if (!sent) return false
    this.pendingSend = { channel: send.channel, at: Date.now() }
    return true
  }

  private flushQueuedSends() {
    const queue = this.queuedSends
    this.queuedSends = []
    this.expireQueuedSends(Date.now(), queue)
    for (const send of queue) {
      if (!this.transmit(send)) this.failQueuedSend(send)
    }
  }

  private expireQueuedSends(now: number, queue = this.queuedSends) {
    for (let index = queue.length - 1; index >= 0; index -= 1) {
      const send = queue[index]!
      if (now - send.at < QUEUED_SEND_MS) continue
      queue.splice(index, 1)
      this.failQueuedSend(send)
    }
  }

  private failQueuedSend(send: QueuedSend) {
    this.rateLimiter.unrecordLast(send.channel)
    const message = "Couldn't reach Twitch, so your message wasn't sent."
    this.pushComposerNotice(send.channel, { id: `${send.channel}:send-not_connected`, message })
    this.emitOutcome({ type: 'rejected', channel: send.channel, message })
  }

  private isPrivileged(channel: string) {
    const role = this.meta.roles[channel]
    return (
      this.account?.login.toLowerCase() === channel ||
      Boolean(role?.isBroadcaster || role?.isModerator || role?.isVip)
    )
  }

  private handleReaderEvent(event: TwitchChatEvent) {
    if (!this.foreground) this.maybePump()
    switch (event.type) {
      case 'connected':
        this.updateMeta({ connected: true, hasConnected: true })
        if (this.readerHasConnected) this.fillGaps()
        this.readerHasConnected = true
        break
      case 'disconnected':
      case 'connection-lost':
        if (this.meta.connected) this.updateMeta({ connected: false })
        break
      case 'auth-failed':
        this.handleAuthFailed()
        break
      case 'room-state': {
        const login = normalizeChannelLogin(event.state.channel)
        if (!this.channels.includes(login)) break
        const room = this.ensureRoom(login)
        if (event.state.roomId) this.setRoomId(room, event.state.roomId)
        this.applyRoomModes(room, event.state.modes, event.state.isComplete)
        break
      }
      case 'message':
        this.ingestMessage(event.message, false)
        break
      case 'system':
        if (event.message.channel && !MODE_CHANGE_NOTICE_IDS.has(event.message.msgId ?? '')) {
          this.pushNotice(normalizeChannelLogin(event.message.channel), event.message)
        }
        break
      case 'clear-msg':
        this.markDeleted(
          normalizeChannelLogin(event.event.channel),
          (row) => row.id === event.event.messageId,
        )
        break
      case 'clear-chat': {
        const channel = normalizeChannelLogin(event.event.channel)
        const target = event.event.targetUserName?.toLowerCase()
        if (target) {
          this.markDeleted(channel, (row) => row.message.userName.toLowerCase() === target)
          const notice = createClearChatModActionMessage(event.event)
          if (notice && !this.hasAttributedModAction(channel, target))
            this.pushNotice(channel, notice)
          if (target === this.account?.login.toLowerCase()) {
            this.applySelfRestriction(channel, event.event.banDurationSeconds)
          }
        } else {
          const role = this.meta.roles[channel]
          const room = this.rooms.get(channel)
          if (this.options.clearChat && room && !role?.isModerator && !role?.isBroadcaster) {
            this.flushRoom(room)
            this.rememberCleared(room)
            room.rows = EMPTY_ROWS
            room.ids.clear()
            room.cacheDirty = true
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
      case 'auth-failed':
        this.handleAuthFailed()
        break
      case 'connected':
        this.clearAuthError()
        for (const room of this.rooms.values()) this.setSendBlock(room, null)
        this.flushQueuedSends()
        this.sender?.probeSendStatus(this.channels)
        break
      case 'verified':
        this.flushQueuedSends()
        break
      case 'self-state':
        this.setSelfRole(normalizeChannelLogin(event.state.channel), event.state)
        break
      case 'system':
        if (event.message.channel) this.handleSendNotice(event.message)
        break
      default:
        break
    }
  }

  private handleAuthFailed() {
    if (this.meta.authError !== AUTH_FAILED_MESSAGE)
      this.updateMeta({ authError: AUTH_FAILED_MESSAGE })
    for (const login of this.channels) {
      this.pushComposerNotice(login, { id: AUTH_NOTICE_ID, message: AUTH_FAILED_MESSAGE })
    }
    for (const send of this.queuedSends.splice(0)) {
      this.rateLimiter.unrecordLast(send.channel)
      this.emitOutcome({ type: 'rejected', channel: send.channel, message: AUTH_FAILED_MESSAGE })
    }
  }

  private clearAuthError() {
    if (!this.meta.authError) return
    this.updateMeta({ authError: null })
    for (const login of this.channels) this.dismissComposerNotice(login, AUTH_NOTICE_ID)
  }

  private ensureRoom(login: string): Room {
    let room = this.rooms.get(login)
    if (!room) {
      room = {
        login,
        roomId: null,
        rows: EMPTY_ROWS,
        pending: [],
        ids: new Set(),
        clearedIds: null,
        dirty: false,
        roomEmotes: null,
        catalog: this.globalCatalog,
        badges: null,
        cheermotes: null,
        sevenTvSubscription: null,
        sharedChat: undefined,
        sharedChatCheckedAt: 0,
        historyRequested: false,
        historyLoading: false,
        historyFilledAt: 0,
        restoredFromCache: false,
        historyNoticeShown: false,
        cacheDirty: false,
        notifyPending: false,
        unprepared: 'none',
        chatters: new Map(),
        chatterList: null,
        reloadingEmotes: false,
        modes: null,
        composer: EMPTY_COMPOSER,
        blockTimer: null,
        dataRoomId: null,
        reconnectGap: null,
        liveSeq: 0,
        historySeq: 0,
      }
      this.rooms.set(login, room)
      this.applyCache(room)
    }
    return room
  }

  private setRoomId(room: Room, roomId: string) {
    if (room.roomId === roomId) return
    room.roomId = roomId
    if (this.activeChannels.includes(room.login)) this.startRoomData(room)
    else this.scheduleLoads()
    this.syncEventSub()
  }

  // Deferred so the caller can say which channels are visible first: setActiveChannels
  // runs after configure, and cached rooms get their id while being created.
  private scheduleLoads() {
    if (this.loadsScheduled) return
    this.loadsScheduled = true
    queueMicrotask(() => {
      this.loadsScheduled = false
      this.drainLoads()
    })
  }

  private drainLoads(now = Date.now()) {
    for (const slots of [this.historySlots, this.roomDataSlots]) {
      for (const slot of slots) {
        if (
          this.rooms.get(slot.room.login) !== slot.room ||
          now - slot.startedAt >= LOAD_SLOT_TIMEOUT_MS
        )
          slots.delete(slot)
      }
    }
    for (const login of this.activeChannels) {
      const room = this.rooms.get(login)
      if (!room) continue
      this.startHistory(room)
      this.startRoomData(room)
    }
    for (const login of this.channels) {
      const room = this.rooms.get(login)
      if (!room || !this.needsHistory(room)) continue
      // Room data waits while any channel's history is still waiting.
      if (this.historySlots.size >= HISTORY_CONCURRENCY) return
      this.startHistory(room)
    }
    for (const login of this.channels) {
      if (this.roomDataSlots.size >= ROOM_DATA_CONCURRENCY) return
      const room = this.rooms.get(login)
      if (room) this.startRoomData(room)
    }
  }

  private needsHistory(room: Room) {
    return this.options.recentMessages && !room.historyRequested
  }

  private startHistory(room: Room) {
    if (!this.needsHistory(room)) return
    room.historyRequested = true
    this.holdSlot(this.historySlots, room, this.loadHistory(room, HISTORY_LIMIT))
  }

  private startRoomData(room: Room) {
    const { roomId } = room
    if (!roomId || room.dataRoomId === roomId) return
    room.dataRoomId = roomId
    this.holdSlot(this.roomDataSlots, room, this.loadRoomData(room, roomId))
  }

  private holdSlot(slots: Set<LoadSlot>, room: Room, load: Promise<unknown>) {
    const slot = { room, startedAt: Date.now() }
    slots.add(slot)
    void load.finally(() => {
      if (slots.delete(slot)) this.drainLoads()
    })
  }

  private loadRoomData(room: Room, roomId: string) {
    return Promise.allSettled([
      loadRoomEmotes(roomId, room.login).then((emotes) => {
        if (this.rooms.get(room.login) !== room || room.roomId !== roomId) return
        room.roomEmotes = emotes
        this.setCatalog(room, this.buildCatalog(emotes))
        this.rehydrate(room)
        this.syncSevenTv(room)
      }),
      this.loadChannelBadges(room),
      this.loadCheermotes(room),
      this.checkSharedChat(room, 'join'),
    ])
  }

  private loadCheermotes(room: Room) {
    const account = this.account
    if (!account || !room.roomId) return
    return fetchCheermotes(room.roomId, account.accessToken, account.clientId)
      .then((cheermotes) => {
        if (this.rooms.get(room.login) !== room) return
        room.cheermotes = cheermotes
        if (this.roomHas(room, (row) => row.kind === 'chat' && (row.message.bits ?? 0) > 0))
          this.rehydrate(room)
      })
      .catch(() => {})
  }

  private roomHas(room: Room, test: (row: ChatRow) => boolean) {
    return room.rows.some(test) || room.pending.some(test)
  }

  private loadChannelBadges(room: Room) {
    const account = this.account
    if (!account || !room.roomId) return
    const roomId = room.roomId
    return fetchChannelBadges(roomId, account.accessToken, account.clientId)
      .then((badges) => {
        if (this.rooms.get(room.login) !== room || room.roomId !== roomId) return
        room.badges = badges
        this.rehydrate(room)
      })
      .catch(() => {})
  }

  private async loadHistory(room: Room, limit: number) {
    if (!this.options.recentMessages || room.historyLoading) return
    room.historyLoading = true
    const gap = room.reconnectGap
    room.reconnectGap = null
    try {
      const outcome = await fetchRecentMessages(room.login, Math.min(this.maxRows, limit))
      if (this.rooms.get(room.login) !== room) return
      if (outcome.status !== 'success') {
        this.noteHistoryUnavailable(room, outcome.status === 'unavailable', gap !== null)
        return
      }
      room.historyNoticeShown = false
      const { messages } = outcome
      if (messages.length === 0) return
      room.historyFilledAt = Date.now()

      const roomId = messages.find((message) => message.roomId)?.roomId
      if (roomId) this.setRoomId(room, roomId)
      this.mergeItems(
        room,
        messages.map((message) => ({ kind: 'chat', message, historical: true, deleted: false })),
        gap?.after ?? null,
        true,
      )
    } catch {
    } finally {
      room.historyLoading = false
      // A reconnect during this request: its response may predate the disconnect.
      if (room.reconnectGap && this.rooms.get(room.login) === room)
        await this.loadHistory(room, GAP_FILL_LIMIT)
    }
  }

  private noteHistoryUnavailable(room: Room, unavailable: boolean, afterReconnect: boolean) {
    if (room.historyNoticeShown) return
    room.historyNoticeShown = true
    let text = unavailable ? RECENT_MESSAGES_UNAVAILABLE_TEXT : RECENT_MESSAGES_ERROR_TEXT
    if (afterReconnect) text += ' Messages sent while you were disconnected may be missing.'
    else if (room.restoredFromCache)
      text += ' Showing chat saved from your last session, so there may be gaps.'
    this.pushNotice(room.login, systemNotice(room.login, text, 'warning'))
  }

  private fillGaps() {
    if (!this.options.recentMessages) return
    const now = Date.now()
    for (const login of this.channels) {
      const room = this.rooms.get(login)
      if (!room || now - room.historyFilledAt < GAP_FILL_MIN_INTERVAL_MS) continue
      // Taken now, before messages from the new connection arrive.
      if (room.reconnectGap?.after == null) room.reconnectGap = { after: this.newestChatTime(room) }
      if (room.historyRequested) void this.loadHistory(room, GAP_FILL_LIMIT)
    }
  }

  private mergeItems(room: Room, items: CachedItem[], gapAfter: number | null, fetched = false) {
    this.flushRoom(room)

    const fresh: ChatRow[] = []
    for (const item of items) {
      if (room.ids.has(item.message.id) || room.clearedIds?.has(item.message.id)) continue
      room.ids.add(item.message.id)
      if (item.kind === 'chat') {
        this.observeChatters(room, item.message)
        const row = this.buildChatRow(room, item.message, item.historical, 0)
        fresh.push(item.deleted ? { ...row, deleted: true } : row)
      } else {
        fresh.push(this.buildNoticeRow(room, item.message, 0))
      }
    }
    if (fresh.length === 0) return
    const times = new Map<ChatRow, number>()
    for (const row of fresh) times.set(row, rowTime(row))
    fresh.sort((a, b) => times.get(b)! - times.get(a)!)

    if (gapAfter !== null) this.noteGap(room, fresh, gapAfter)
    if (fetched) {
      for (const row of fresh) {
        if (row.kind !== 'chat' || !row.mentionsSelf || row.deleted) continue
        if (gapAfter !== null && rowTime(row) > gapAfter) continue
        this.emitMention(room.login, row.message, 'history')
      }
    }

    const merged = mergeNewestFirst(room.rows, fresh)
    const top = room.liveSeq
    for (let index = 0; index < merged.length; index += 1) {
      const row = merged[index]!
      const seq = top - index
      if (row.seq !== seq) merged[index] = { ...row, seq }
    }
    room.historySeq = top - merged.length
    this.replaceRows(room, merged)
    this.notifyRoom(room)
  }

  private rememberCleared(room: Room) {
    const cleared = room.clearedIds ?? new Set<string>()
    for (let index = room.rows.length - 1; index >= 0; index -= 1) {
      const row = room.rows[index]!
      cleared.add(row.id)
    }
    for (const id of cleared) {
      if (cleared.size <= CLEARED_ID_CAP) break
      cleared.delete(id)
    }
    room.clearedIds = cleared.size > 0 ? cleared : null
  }

  private setSelfRole(
    login: string,
    role: { isBroadcaster: boolean; isModerator: boolean; isVip: boolean },
  ) {
    const current = this.meta.roles[login]
    const next = {
      isBroadcaster: role.isBroadcaster,
      isModerator: role.isModerator,
      isVip: role.isVip,
    }
    if (
      current?.isBroadcaster === next.isBroadcaster &&
      current?.isModerator === next.isModerator &&
      current?.isVip === next.isVip
    ) {
      return
    }
    this.updateMeta({ roles: { ...this.meta.roles, [login]: next } })
    this.syncEventSub()
  }

  private isOwnMessage(message: TwitchChatMessage) {
    const self = this.account?.login.toLowerCase()
    return Boolean(self) && message.userName.toLowerCase() === self
  }

  private newestChatTime(room: Room): number | null {
    this.flushRoom(room)
    const newest = room.rows.find((row) => row.kind === 'chat')
    return newest ? rowTime(newest) : null
  }

  private noteGap(room: Room, rows: ChatRow[], after: number) {
    let unread = false
    for (const row of rows) {
      if (row.kind !== 'chat' || rowTime(row) <= after || this.isOwnMessage(row.message)) continue
      if (this.isHiddenUser(row.message)) continue
      unread = true
      if (row.mentionsSelf) this.emitMention(room.login, row.message, 'gap')
    }
    if (
      !unread ||
      this.activeChannels.includes(room.login) ||
      this.meta.activity[room.login]?.unread
    )
      return
    this.updateMeta({ activity: { ...this.meta.activity, [room.login]: { unread: true } } })
  }

  private matchPing(message: TwitchChatMessage): PingMatch | null {
    const self = this.account?.login.toLowerCase() ?? null
    if (message.userName.toLowerCase() === self) return null
    if (this.isHiddenUser(message)) return null
    for (const rule of this.pingRules) {
      if (rule.regex.test(message.text))
        return { ruleId: rule.id, pattern: rule.pattern, notify: rule.notify }
    }
    if (self && this.options.mentionPings && textMentionsLogin(message.text, self)) {
      return { ruleId: USERNAME_MENTION_RULE_ID, pattern: self, notify: true }
    }
    return null
  }

  private isHiddenUser(message: { userId: string | null; userName: string }) {
    return this.options.hideBlockedUsers && blockedUsers.isBlocked(message.userId, message.userName)
  }

  private emitMention(
    channel: string,
    message: TwitchChatMessage,
    source: ChatMentionEvent['source'],
  ) {
    const ping = this.matchPing(message)
    if (!ping) return
    const event: ChatMentionEvent = {
      channel,
      message,
      ping,
      source,
      inBackground: !this.foreground,
    }
    devChatLogger.debug('notify:mention', {
      channel,
      from: message.userName,
      text: message.text.slice(0, 80),
      source,
      inBackground: event.inBackground,
    })
    chatEvents.emit('mention', event)
  }

  restoreCache(): Promise<void> {
    this.cacheLoad ??= loadChannelCaches().then((caches) => {
      if (this.cached) return
      this.cached = new Map(caches.map((cache) => [cache.login, cache]))
      for (const room of this.rooms.values()) this.applyCache(room)
      this.dropUnusedCache()
    })
    return this.cacheLoad
  }

  private applyCache(room: Room) {
    const cache = this.cached?.get(room.login)
    if (!cache) return
    this.cached!.delete(room.login)
    if (cache.roomId) this.setRoomId(room, cache.roomId)
    const items = cache.items
      .slice(-this.maxRows)
      .flatMap((item): CachedItem[] =>
        item.kind === 'chat' ? [{ ...item, historical: true }] : [],
      )
    this.mergeItems(room, items, null)
    if (items.length > 0) room.restoredFromCache = true
    room.cacheDirty = false
  }

  private dropUnusedCache() {
    if (!this.cached || this.channels.length === 0) return
    for (const login of this.cached.keys()) {
      if (this.channels.includes(login)) continue
      this.cached.delete(login)
      deleteChannelCache(login)
    }
  }

  saveCache(force: boolean) {
    const now = Date.now()
    if (!force && now - this.lastSaveAt < 1000) return
    this.lastSaveAt = now
    this.saveQueue = []
    for (const login of this.channels) this.saveRoom(login, now)
  }

  private saveNextQueued(now: number) {
    let login = this.saveQueue.shift()
    while (login !== undefined && !this.saveRoom(login, now)) login = this.saveQueue.shift()
  }

  private saveRoom(login: string, now: number): boolean {
    const room = this.rooms.get(login)
    if (!room) return false
    this.flushRoom(room)
    if (!room.cacheDirty) return false
    room.cacheDirty = false
    // Only chat messages. System notices (chat mode summaries, mod actions,
    // command feedback) have per-run ids, so the next run would show them
    // again next to the fresh ones Twitch sends on join.
    const items: CachedItem[] = []
    for (let index = room.rows.length - 1; index >= 0; index -= 1) {
      const row = room.rows[index]!
      if (row.kind !== 'chat') continue
      items.push({
        kind: 'chat',
        message: row.message,
        historical: row.historical,
        deleted: row.deleted,
      })
    }
    saveChannelCache({ login, roomId: room.roomId, savedAt: now, items })
    return true
  }

  private buildChatRow(
    room: Room,
    message: TwitchChatMessage,
    historical: boolean,
    seq: number,
  ): ChatMessageRow {
    const mentionsSelf = this.matchPing(message) !== null
    const base = {
      kind: 'chat' as const,
      id: message.id,
      message,
      mentionsSelf,
      historical,
      deleted: message.deletedAt !== null,
      seq,
    }
    if (this.shouldDefer(room)) {
      if (room.unprepared === 'none') room.unprepared = 'some'
      return { ...base, tokens: [], badges: [], source: null, memberBadge: null, unprepared: true }
    }

    const { tokens } = tokenizeMessage(message.text, {
      twitchEmotes: message.emotes,
      gifs: message.gifs,
      catalog: room.catalog ?? this.globalCatalog,
      cheermotes: (message.bits ?? 0) > 0 ? (room.cheermotes ?? DEFAULT_CHEERMOTES) : null,
      selfLogin: this.account?.login ?? null,
      zeroWidth: this.options.zeroWidth,
    })
    const first = tokens[0]
    if (
      message.reply &&
      first?.kind === 'mention' &&
      first.login === message.reply.parentUserName.toLowerCase()
    ) {
      tokens.shift()
    }
    const sourceRoomId = message.sourceRoomId ?? null
    const badgeMap = sourceRoomId ? this.badgesForRoom(sourceRoomId) : room.badges
    return {
      ...base,
      tokens,
      badges: this.resolveBadges(message.badges, badgeMap),
      source: sourceRoomId ? this.sourceChannel(sourceRoomId) : null,
      memberBadge: message.userId ? (this.memberBadges.get(message.userId) ?? null) : null,
    }
  }

  private resolveBadges(
    badges: readonly { set: string; version: string }[],
    map: TwitchBadgeMap | null,
  ) {
    const images: TwitchBadgeImage[] = []
    for (const badge of badges) {
      const key = `${badge.set}/${badge.version}`
      const image = map?.get(key) ?? this.globalBadges?.get(key)
      if (image) images.push(image)
    }
    return images
  }

  private buildNoticeRow(room: Room, message: TwitchSystemMessage, seq: number): ChatNoticeRow {
    if (message.details && this.shouldDefer(room)) {
      if (room.unprepared === 'none') room.unprepared = 'some'
      return {
        kind: 'notice',
        id: message.id,
        message,
        tokens: [],
        badges: [],
        seq,
        unprepared: true,
      }
    }
    const tokens = message.details
      ? tokenizeMessage(message.details, {
          twitchEmotes: message.detailsEmotes ?? [],
          catalog: room.catalog ?? this.globalCatalog,
          selfLogin: null,
          zeroWidth: this.options.zeroWidth,
        }).tokens
      : []
    const badges =
      message.event === 'announcement' ? this.resolveBadges(message.badges, room.badges) : []
    return { kind: 'notice', id: message.id, message, tokens, badges, seq }
  }

  private prepareRows(room: Room) {
    this.flushRoom(room)
    const all = room.unprepared === 'all'
    room.unprepared = 'none'
    this.preparing = room
    try {
      const rebuild = (row: ChatRow): ChatRow => {
        if (row.kind === 'chat') {
          const rebuilt = this.buildChatRow(room, row.message, row.historical, row.seq)
          if (!row.deleted && !row.suspicious) return rebuilt
          return { ...rebuilt, deleted: row.deleted, suspicious: row.suspicious }
        }
        if (row.kind === 'automod') return this.buildAutomodRow(room, row.message, row.seq)
        return this.buildNoticeRow(room, row.message, row.seq)
      }
      let changed = false
      const rows = room.rows.map((row) => {
        if (!all && !row.unprepared) return row
        const next = rebuild(row)
        if (sameRowData(row, next)) return row
        changed = true
        return next
      })
      if (changed) room.rows = rows
    } finally {
      this.preparing = null
    }
  }

  private ingestMessage(
    message: TwitchChatMessage,
    historical: boolean,
    suspicious?: SuspiciousStatus,
  ) {
    const login = normalizeChannelLogin(message.channel)
    if (!this.channels.includes(login)) return
    const room = this.ensureRoom(login)
    if (room.clearedIds?.has(message.id)) return
    if (room.ids.has(message.id)) {
      if (!historical) {
        this.updateRow(room, message.id, (row) =>
          row.kind === 'chat' && row.suspicious && !row.message.color
            ? { ...this.buildChatRow(room, message, false, row.seq), suspicious: row.suspicious }
            : row,
        )
      }
      return
    }
    if (message.roomId && !room.roomId) this.setRoomId(room, message.roomId)

    const row = this.buildChatRow(room, message, historical, ++room.liveSeq)
    room.ids.add(row.id)
    this.observeChatters(room, message)
    this.queueRow(room, suspicious ? { ...row, suspicious } : row)

    const own = this.isOwnMessage(message)
    if (!historical && own) {
      // The send connection leaves channels after probing, so Twitch won't
      // send it a new USERSTATE when we're modded or unmodded. Our own message
      // coming back on the read connection carries current roles, like Peepochat.
      const otherRoom =
        message.sourceRoomId && message.sourceRoomId !== (message.roomId ?? room.roomId)
      if (!otherRoom) this.setSelfRole(login, message.flags)
      if (this.pendingSend?.channel === login) this.pendingSend = null
      this.emitOutcome({
        type: 'echo',
        channel: login,
        text: message.text,
        isAction: message.flags.isAction,
      })
    }

    if (!historical && row.mentionsSelf) this.emitMention(login, message, 'live')

    if (
      !historical &&
      !own &&
      !this.activeChannels.includes(login) &&
      !this.isHiddenUser(message)
    ) {
      if (!this.meta.activity[login]?.unread) {
        this.meta = {
          ...this.meta,
          activity: { ...this.meta.activity, [login]: { unread: true } },
        }
        this.metaDirty = true
        this.scheduleFlush()
      }
    }
  }

  private pushNotice(login: string, message: TwitchSystemMessage) {
    if (!this.channels.includes(login)) return
    const room = this.ensureRoom(login)
    if (room.ids.has(message.id)) return
    room.ids.add(message.id)
    this.queueRow(room, this.buildNoticeRow(room, message, ++room.liveSeq))
  }

  private queueRow(room: Room, row: ChatRow) {
    room.pending.push(row)
    if (room.pending.length >= this.maxRows) this.flushRoom(room)
    this.scheduleFlush(room)
  }

  private markDeleted(login: string, match: (row: ChatMessageRow) => boolean) {
    const room = this.rooms.get(login)
    if (!room) return
    this.flushRoom(room)
    let rows: ChatRow[] | null = null
    for (let index = 0; index < room.rows.length; index += 1) {
      const row = room.rows[index]!
      if (row.kind !== 'chat' || row.deleted || !match(row)) continue
      rows ??= room.rows.slice()
      rows[index] = { ...row, deleted: true }
    }
    if (rows) {
      room.rows = rows
      room.cacheDirty = true
      room.dirty = true
      this.scheduleFlush(room)
    }
  }

  private updateRow(room: Room, id: string, update: (row: ChatRow) => ChatRow | null): boolean {
    this.flushRoom(room)
    const index = room.rows.findIndex((row) => row.id === id)
    if (index < 0) return false
    const current = room.rows[index]!
    const next = update(current)
    if (next === current) return true
    const rows = room.rows.slice()
    if (next) {
      rows[index] = next
    } else {
      rows.splice(index, 1)
      room.ids.delete(id)
    }
    room.rows = rows
    room.cacheDirty = true
    this.notifyRoom(room)
    return true
  }

  private syncEventSub() {
    const account = this.account
    if (!account) {
      this.eventSub.configure(null, [])
      return
    }
    const self = account.login.toLowerCase()
    const channels = this.channels.flatMap((login) => {
      const roomId = this.rooms.get(login)?.roomId
      if (!roomId) return []
      const role = this.meta.roles[login]
      const canModerate = login === self || Boolean(role?.isBroadcaster || role?.isModerator)
      return [{ login, roomId, canModerate }]
    })
    this.eventSub.configure(
      { accessToken: account.accessToken, clientId: account.clientId, userId: account.id },
      buildEventSubSubscriptions({
        account,
        channels,
        showSuspiciousActivity: this.options.showSuspiciousActivity,
      }),
    )
  }

  private handleEventSub(notification: EventSubNotification) {
    if (!this.foreground) this.maybePump()
    const { event, type, messageId, timestamp } = notification
    const login = normalizeChannelLogin(
      notification.channelLogin ||
        (typeof event.broadcaster_user_login === 'string' ? event.broadcaster_user_login : ''),
    )
    if (!login || !this.channels.includes(login)) return
    const room = this.ensureRoom(login)

    switch (type) {
      case 'channel.moderate': {
        const parsed = parseChannelModerate(event, login, room.roomId, messageId, timestamp)
        if (!parsed) return
        this.removeAnonymousModActions(room, extractModerateTargetNames(event))
        this.pushNotice(login, parsed.message)
        const { action } = parsed
        const isSelf =
          (action.targetUserId && action.targetUserId === this.account?.id) ||
          action.targetUserName === this.account?.login.toLowerCase()
        if (isSelf && (action.kind === 'untimeout' || action.kind === 'unban'))
          this.setSendBlock(room, null)
        return
      }
      case 'automod.message.hold': {
        const held = parseAutomodHold(event, login, room.roomId)
        if (held) this.upsertAutomod(room, held)
        return
      }
      case 'automod.message.update': {
        const update = parseAutomodUpdate(event)
        if (update) this.resolveAutomod(login, update.messageId, update.status)
        return
      }
      case 'channel.chat.user_message_hold': {
        const held = parseOwnHeldMessage(event)
        if (!held) return
        this.dismissComposerNotice(login, `${login}:automod`)
        this.pushComposerNotice(login, {
          id: ownHeldNoticeId(login, held.messageId),
          message: OWN_HELD_NOTICE,
        })
        return
      }
      case 'channel.chat.user_message_update': {
        const update = parseOwnHeldMessage(event)
        if (!update?.status) return
        this.dismissComposerNotice(login, ownHeldNoticeId(login, update.messageId))
        const message = ownHeldResultMessage(
          login,
          room.roomId,
          update.messageId,
          update.status,
          timestamp,
        )
        if (message) this.pushNotice(login, message)
        return
      }
      case 'channel.suspicious_user.message': {
        if (!this.options.showSuspiciousActivity) return
        const parsed = parseSuspiciousMessage(event, login, room.roomId, timestamp)
        if (!parsed) return
        const { message, status } = parsed
        const marked = this.updateRow(room, message.id, (row) =>
          row.kind === 'chat' ? { ...row, suspicious: status } : row,
        )
        if (marked) return
        this.ingestMessage(message, false, status)
        return
      }
      case 'channel.suspicious_user.update': {
        if (!this.options.showSuspiciousActivity) return
        const message = parseSuspiciousUpdate(event, login, room.roomId, messageId, timestamp)
        if (message) this.pushNotice(login, message)
        return
      }
      default:
        return
    }
  }

  private buildAutomodRow(room: Room, message: AutomodHeldMessage, seq: number): ChatAutomodRow {
    if (this.shouldDefer(room)) {
      if (room.unprepared === 'none') room.unprepared = 'some'
      return {
        kind: 'automod',
        id: message.id,
        message,
        tokens: [],
        badges: [],
        seq,
        unprepared: true,
      }
    }
    const { tokens } = tokenizeMessage(message.text, {
      twitchEmotes: message.emotes,
      catalog: room.catalog ?? this.globalCatalog,
      selfLogin: this.account?.login ?? null,
      zeroWidth: this.options.zeroWidth,
    })
    return {
      kind: 'automod',
      id: message.id,
      message,
      tokens,
      badges: this.resolveBadges(message.badges, room.badges),
      seq,
    }
  }

  private upsertAutomod(room: Room, message: AutomodHeldMessage) {
    const replaced = this.updateRow(room, message.id, (row) =>
      row.kind === 'automod' && row.message.status === 'pending'
        ? this.buildAutomodRow(room, message, row.seq)
        : row,
    )
    if (replaced || room.ids.has(message.id)) return
    room.ids.add(message.id)
    this.queueRow(room, this.buildAutomodRow(room, message, ++room.liveSeq))
  }

  resolveAutomod(login: string, messageId: string, status: Exclude<AutomodHeldStatus, 'pending'>) {
    const channel = normalizeChannelLogin(login)
    const room = this.rooms.get(channel)
    if (!room) return
    this.updateRow(room, automodHeldId(channel, messageId), (row) => {
      if (row.kind !== 'automod' || row.message.status !== 'pending') return row
      if (status !== 'expired') return null
      return { ...row, message: { ...row.message, status } }
    })
  }

  private removeAnonymousModActions(room: Room, targets: string[]) {
    if (targets.length === 0) return
    const isAnonymous = (row: ChatRow) =>
      row.kind === 'notice' &&
      targets.some((name) => isAnonymousBanTimeoutSystemMessage(row.message, name))
    this.flushRoom(room)
    if (!room.rows.some(isAnonymous)) return
    room.rows = room.rows.filter((row) => {
      if (!isAnonymous(row)) return true
      room.ids.delete(row.id)
      return false
    })
    this.notifyRoom(room)
  }

  private hasAttributedModAction(login: string, target: string) {
    const room = this.rooms.get(login)
    if (!room) return false
    const since = Date.now() - MOD_ACTION_DEDUPE_MS
    const matches = (row: ChatRow) =>
      row.kind === 'notice' &&
      row.message.event === 'mod_action' &&
      row.message.actor !== null &&
      row.message.target?.userName === target &&
      rowTime(row) >= since
    if (room.pending.some(matches)) return true
    const end = Math.min(room.rows.length, 50)
    for (let index = 0; index < end; index += 1) {
      if (matches(room.rows[index]!)) return true
    }
    return false
  }

  private applyRoomModes(room: Room, patch: TwitchChatModesPatch, complete: boolean) {
    const previous = room.modes
    const next = mergeChatModes(previous, patch)
    if (previous === null && !complete) return
    room.modes = next
    this.updateMeta({ modes: { ...this.meta.modes, [room.login]: next } })

    const lines =
      previous === null ? [formatChatModesSummary(next)] : describeChatModeChanges(previous, next)
    for (const line of lines) {
      if (line) this.pushNotice(room.login, systemNotice(room.login, line))
    }
  }

  private emitOutcome(outcome: SendOutcome) {
    for (const listener of this.outcomeListeners) listener(outcome)
  }

  private setComposer(room: Room, composer: ComposerState) {
    room.composer = composer
    notifyListeners(this.composerListeners, room.login)
  }

  private setSendBlock(room: Room, block: SendBlock | null) {
    if (room.blockTimer) clearTimeout(room.blockTimer)
    room.blockTimer = null
    if (!block && !room.composer.block) return

    const timeoutNoticeId = `${room.login}:timeout`
    if (block?.kind === 'timeout' && block.expiresAt) {
      room.blockTimer = setTimeout(
        () => {
          room.blockTimer = null
          this.setSendBlock(room, null)
        },
        Math.max(0, block.expiresAt - Date.now()),
      )
    }
    const notices = block
      ? room.composer.notices
      : room.composer.notices.filter((entry) => entry.id !== timeoutNoticeId)
    this.setComposer(room, { notices, block })
  }

  private applySelfRestriction(channel: string, durationSeconds: number | null) {
    const room = this.rooms.get(channel)
    if (!room) return
    if (durationSeconds && durationSeconds > 0) {
      const message = selfTimeoutMessage(durationSeconds)
      this.setSendBlock(room, {
        kind: 'timeout',
        message,
        expiresAt: Date.now() + durationSeconds * 1000,
      })
      this.pushComposerNotice(channel, { id: `${channel}:timeout`, message })
    } else {
      this.setSendBlock(room, { kind: 'ban', message: SELF_BAN_MESSAGE, expiresAt: null })
    }
  }

  private handleSendNotice(message: TwitchSystemMessage) {
    const channel = normalizeChannelLogin(message.channel ?? '')
    const room = this.rooms.get(channel)
    if (!room || !this.channels.includes(channel)) return
    if (MODE_CHANGE_NOTICE_IDS.has(message.msgId ?? '')) return

    const block = classifySendBlock(message)
    if (block) this.setSendBlock(room, block)

    if (isSendRejection(message)) {
      const pending = this.pendingSend
      if (pending?.channel === channel && Date.now() - pending.at < PENDING_SEND_MS) {
        this.rateLimiter.unrecordLast(channel)
        this.pendingSend = null
      }
      this.emitOutcome({ type: 'rejected', channel, message: message.text })
    }

    if (block?.kind === 'ban') return
    const lower = message.text.toLowerCase()
    const id = block
      ? `${channel}:timeout`
      : lower.includes('automod')
        ? `${channel}:automod`
        : message.id
    this.pushComposerNotice(channel, { id, message: message.text })
  }

  private observeChatters(room: Room, message: TwitchChatMessage) {
    const seenAt = timestampMs(message.receivedAt)
    this.observeChatter(room, message.userName, message.displayName, seenAt, message.flags)
    if (message.reply?.parentUserName) {
      this.observeChatter(
        room,
        message.reply.parentUserName,
        message.reply.parentDisplayName,
        seenAt,
        null,
      )
    }
  }

  private observeChatter(
    room: Room,
    userName: string,
    displayName: string,
    seenAt: number,
    flags: ChatterFlags | null,
  ) {
    const login = userName.toLowerCase()
    if (!login) return
    const existing = room.chatters.get(login)
    if (existing) {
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
    if (this.chatterListeners.has(room.login)) this.scheduleChatterNotify(room)
  }

  private scheduleChatterNotify(room: Room) {
    this.chatterDirty.add(room)
    if (this.chatterTimer) return
    this.chatterTimer = setTimeout(() => {
      this.chatterTimer = null
      const rooms = Array.from(this.chatterDirty)
      this.chatterDirty.clear()
      for (const dirty of rooms) notifyListeners(this.chatterListeners, dirty.login)
    }, CHATTER_NOTIFY_MS)
  }

  private rehydrate(room: Room) {
    if (room.rows.length === 0 && room.pending.length === 0) return
    room.unprepared = 'all'
    if (!this.foreground) {
      room.notifyPending = true
      return
    }
    if (!this.isWatched(room)) return
    this.staleRooms.add(room)
    this.rehydrateTimer ??= setTimeout(() => this.runRehydrate(), REHYDRATE_DELAY_MS)
  }

  private runRehydrate() {
    const rooms = Array.from(this.staleRooms)
    this.cancelRehydrate()
    for (const room of rooms) {
      if (this.rooms.get(room.login) !== room) continue
      if (!this.foreground) {
        room.notifyPending = true
        continue
      }
      if (!this.isWatched(room)) continue
      this.prepareRows(room)
      this.notifyRoom(room)
    }
  }

  private cancelRehydrate() {
    if (this.rehydrateTimer) clearTimeout(this.rehydrateTimer)
    this.rehydrateTimer = null
    this.staleRooms.clear()
  }

  private badgesForRoom(roomId: string): TwitchBadgeMap | null {
    for (const room of this.rooms.values()) {
      if (room.roomId === roomId && room.badges) return room.badges
    }
    const cached = this.sourceBadges.get(roomId)
    if (cached === 'loading') return null
    if (cached) return cached
    const account = this.account
    if (!account) return null
    this.sourceBadges.set(roomId, 'loading')
    void fetchChannelBadges(roomId, account.accessToken, account.clientId)
      .then((badges) => {
        this.sourceBadges.set(roomId, badges)
        this.rehydrateSourceRows(roomId)
      })
      .catch(() => this.sourceBadges.delete(roomId))
    return null
  }

  private sourceChannel(roomId: string): SourceChannel {
    const profile = this.sourceProfiles.get(roomId)
    if (!profile) void this.loadSourceProfiles([roomId])
    return profile ?? { login: '', displayName: 'Shared chat', avatarUrl: '' }
  }

  private async loadSourceProfiles(ids: string[]): Promise<void> {
    const account = this.account
    const missing = ids.filter(
      (id) => !this.sourceProfiles.has(id) && !this.sourceProfileFetches.has(id),
    )
    if (!account || missing.length === 0) return
    for (const id of missing) this.sourceProfileFetches.add(id)
    try {
      const users = await fetchTwitchUsersById(missing, account.accessToken, account.clientId)
      for (const user of users) {
        this.sourceProfiles.set(user.id, {
          login: user.login,
          displayName: user.displayName || user.login,
          avatarUrl: user.profileImageUrl,
        })
      }
      for (const user of users) this.rehydrateSourceRows(user.id)
      for (const user of users) this.sourceProfileFetches.delete(user.id)
    } catch {
      for (const id of missing) this.sourceProfileFetches.delete(id)
    }
  }

  private rehydrateSourceRows(roomId: string) {
    for (const room of this.rooms.values()) {
      if (this.roomHas(room, (row) => row.kind === 'chat' && row.message.sourceRoomId === roomId)) {
        this.rehydrate(room)
      }
    }
  }

  private async checkSharedChat(room: Room, kind: 'join' | 'refresh') {
    const account = this.account
    const roomId = room.roomId
    if (!account || !roomId) return
    room.sharedChatCheckedAt = Date.now()
    let session
    try {
      session = await fetchSharedChatSession(roomId, account.accessToken, account.clientId)
    } catch {
      return
    }
    if (this.rooms.get(room.login) !== room || room.roomId !== roomId) return

    const previous = room.sharedChat
    if (!session) {
      room.sharedChat = null
      if (previous) {
        this.pushComposerNotice(room.login, {
          id: `shared-chat:${room.login}:${previous.sessionId}:end`,
          message: SHARED_CHAT_ENDED_NOTICE,
        })
      }
      return
    }

    const key = participantKey(session.participantIds)
    room.sharedChat = { sessionId: session.sessionId, key }
    if (previous?.sessionId === session.sessionId && previous.key === key) return

    await this.loadSourceProfiles(session.participantIds)
    if (this.rooms.get(room.login) !== room) return
    const participants = session.participantIds.map((id) => {
      const profile = this.sourceProfiles.get(id)
      return { userId: id, login: profile?.login ?? '', displayName: profile?.displayName ?? id }
    })
    const message = formatSharedChatNotice(participants, roomId, kind === 'join' ? 'active' : 'now')
    if (!message) return
    this.pushComposerNotice(room.login, {
      id: `shared-chat:${room.login}:${session.sessionId}${kind === 'join' ? '' : `:${key}`}`,
      message,
    })
  }

  private refreshMemberBadges() {
    if (this.memberBadgesLoading) return
    this.memberBadgesLoading = true
    this.memberBadgesAt = Date.now()
    void loadMemberBadges()
      .then((badges) => {
        if (sameMemberBadges(this.memberBadges, badges)) return
        this.memberBadges = badges
        for (const room of this.rooms.values()) this.rehydrate(room)
      })
      .catch(() => {})
      .finally(() => {
        this.memberBadgesLoading = false
      })
  }

  private syncSevenTv(room: Room) {
    const binding = room.roomId ? getSevenTvBinding(room.roomId) : null
    const wanted =
      this.options.liveEmoteUpdates && this.options.providers['7tv'] && binding
        ? { emoteSetId: binding.emoteSetId, userId: binding.userId }
        : null
    const current = room.sevenTvSubscription
    if (current?.emoteSetId === wanted?.emoteSetId && current?.userId === wanted?.userId) return
    this.unsubscribeSevenTv(room)
    if (wanted && room.roomId) {
      this.sevenTv.subscribeRoom(room.roomId, wanted.emoteSetId, wanted.userId)
      room.sevenTvSubscription = wanted
    }
  }

  private unsubscribeSevenTv(room: Room) {
    const current = room.sevenTvSubscription
    if (!current || !room.roomId) return
    this.sevenTv.unsubscribeRoom(room.roomId, current.emoteSetId, current.userId)
    room.sevenTvSubscription = null
  }

  private maybePauseSevenTv(now: number) {
    const after = this.options.sevenTvBackgroundPauseMs
    if (after === null || !this.hiddenAt || this.sevenTv.isPaused || now - this.hiddenAt < after)
      return
    this.sevenTv.pause()
    devChatLogger.debug('7tv:pause', { awayMs: now - this.hiddenAt })
  }

  private catchUpSevenTv() {
    for (const room of this.rooms.values()) {
      const roomId = room.roomId
      if (!roomId || !room.roomEmotes || !room.sevenTvSubscription) continue
      void fetchSevenTvRoomEmotes(roomId)
        .then((emotes) => {
          if (this.rooms.get(room.login) !== room || room.roomId !== roomId || !room.roomEmotes)
            return
          if (!sameEmotes(room.roomEmotes['7tv'], emotes)) this.setSevenTvEmotes(room, emotes)
          this.syncSevenTv(room)
        })
        .catch(() => {})
    }
  }

  private setSevenTvEmotes(room: Room, seventv: EmoteEntry[]) {
    if (!room.roomEmotes || !room.roomId) return
    room.roomEmotes = { ...room.roomEmotes, '7tv': seventv }
    setCachedRoomEmotes(room.roomId, room.roomEmotes)
    this.setCatalog(room, this.buildCatalog(room.roomEmotes))
    this.rehydrate(room)
  }

  private applySevenTvUpdate(event: SevenTvEmoteSetUpdate) {
    const actor = event.actorName.trim() || 'Someone'
    for (const room of this.rooms.values()) {
      if (!room.roomEmotes || room.sevenTvSubscription?.emoteSetId !== event.emoteSetId) continue
      let emotes = room.roomEmotes['7tv']
      const notices: string[] = []

      for (const raw of event.added) {
        const entry = mapSevenTv(raw)
        if (!entry) continue
        emotes = [...emotes.filter((emote) => emote.id !== entry.id), entry]
        if (this.options.showUnlisted || entry.listed !== false)
          notices.push(`${actor} added 7TV emote ${entry.code}`)
      }
      for (const { id } of event.removed) {
        const existing = emotes.find((emote) => emote.id === id)
        if (!existing) continue
        emotes = emotes.filter((emote) => emote.id !== id)
        notices.push(`${actor} removed 7TV emote ${existing.code}`)
      }
      for (const { id, newName } of event.renamed) {
        const existing = emotes.find((emote) => emote.id === id)
        if (!existing || existing.code === newName) continue
        emotes = emotes.map((emote) => (emote.id === id ? { ...emote, code: newName } : emote))
        notices.push(`${actor} renamed 7TV emote ${existing.code} to ${newName}`)
      }

      if (emotes === room.roomEmotes['7tv']) continue
      this.setSevenTvEmotes(room, emotes)
      for (const text of notices) this.pushNotice(room.login, systemNotice(room.login, text))
    }
  }

  private async applySevenTvSetChange(event: SevenTvUserEmoteSetChange) {
    const actor = event.actorName.trim() || 'Someone'
    for (const room of this.rooms.values()) {
      const roomId = room.roomId
      const binding = roomId ? getSevenTvBinding(roomId) : null
      if (!roomId || !binding || binding.userId !== event.userId) continue
      if (event.connectionIndex >= 0 && binding.connectionIndex !== event.connectionIndex) continue
      try {
        const set = await fetchSevenTvEmoteSet(roomId, event.emoteSetId)
        if (this.rooms.get(room.login) !== room || room.roomId !== roomId) continue
        this.setSevenTvEmotes(room, set.emotes)
        this.syncSevenTv(room)
        this.pushNotice(
          room.login,
          systemNotice(room.login, `${actor} switched 7TV emote set to ${set.name}`),
        )
      } catch {}
    }
  }

  private scheduleFlush(room?: Room) {
    // Timers don't run in the background; `pump()` flushes instead.
    if (this.flushTimer || !this.foreground) return
    if (room && !this.isWatched(room)) return
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null
      this.flushAll(true)
    }, this.options.flushIntervalMs)
  }

  private flushAll(watchedOnly = false) {
    for (const room of this.rooms.values()) {
      if (watchedOnly && !this.isWatched(room)) continue
      if (room.pending.length > 0 || room.dirty) {
        this.flushRoom(room)
        this.notifyRoom(room)
      }
    }
    if (this.metaDirty && this.foreground) {
      this.metaDirty = false
      for (const listener of this.metaListeners) listener()
    }
  }

  private flushRoom(room: Room) {
    if (room.pending.length === 0) return
    const incoming = room.pending.reverse()
    room.pending = []
    if (room.unprepared === 'none' && incoming.some((row) => row.unprepared))
      room.unprepared = 'some'
    this.replaceRows(room, incoming.concat(room.rows))
    room.dirty = true
  }

  /** Takes ownership of `rows`, which must be a fresh array. */
  private replaceRows(room: Room, rows: ChatRow[]) {
    if (rows.length > this.maxRows) {
      for (let index = this.maxRows; index < rows.length; index += 1)
        room.ids.delete(rows[index]!.id)
      rows.length = this.maxRows
    }
    room.rows = rows
    room.cacheDirty = true
  }

  private notifyRoom(room: Room) {
    room.dirty = false
    if (!this.foreground) {
      room.notifyPending = true
      return
    }
    notifyListeners(this.roomListeners, room.login)
  }

  private isWatched(room: Room) {
    return this.foreground && (this.roomListeners.get(room.login)?.size ?? 0) > 0
  }

  private shouldDefer(room: Room) {
    return this.preparing !== room && !this.isWatched(room)
  }

  private setCatalog(room: Room, catalog: EmoteCatalog) {
    room.catalog = catalog
    notifyListeners(this.catalogListeners, room.login)
  }

  private setGlobalCatalog(catalog: EmoteCatalog | null) {
    this.globalCatalog = catalog
    for (const login of this.catalogListeners.keys()) {
      if (!this.rooms.has(login)) notifyListeners(this.catalogListeners, login)
    }
  }

  private updateMeta(patch: Partial<ChatMeta>) {
    this.meta = { ...this.meta, ...patch }
    if (!this.foreground) {
      this.metaDirty = true
      return
    }
    for (const listener of this.metaListeners) listener()
  }

  private restartLivePolling() {
    this.lastLivePollAt = 0
    if (!this.account || this.channels.length === 0) return
    void this.pollLive()
  }

  private async pollLive() {
    const account = this.account
    if (!account || this.channels.length === 0 || this.livePolling) return
    this.livePolling = true
    this.lastLivePollAt = Date.now()
    const channels = [...this.channels]
    try {
      const streams = await fetchLiveStreams(channels, account.accessToken, account.clientId)
      if (this.account !== account) return
      const previous = this.meta.live
      const live: Record<string, TwitchLiveStream> = {}
      let changed = streams.length !== Object.keys(previous).length
      for (const stream of streams) {
        const same = sameStream(stream, previous[stream.login])
        live[stream.login] = same ? previous[stream.login]! : stream
        if (!same) changed = true
      }

      for (const stream of streams) {
        if (!this.meta.liveChecked[stream.login] || this.meta.live[stream.login]) continue
        devChatLogger.debug('notify:live', {
          channel: stream.login,
          title: stream.title,
          inBackground: !this.foreground,
        })
        chatEvents.emit('live', { channel: stream.login, stream, inBackground: !this.foreground })
      }
      const current = new Set(this.channels)
      const unchecked = channels.filter(
        (login) => current.has(login) && !this.meta.liveChecked[login],
      )
      for (const login of Object.keys(live)) {
        if (!current.has(login)) {
          delete live[login]
          changed = true
        }
      }
      if (unchecked.length > 0) {
        const liveChecked = { ...this.meta.liveChecked }
        for (const login of unchecked) liveChecked[login] = true
        this.updateMeta(changed ? { live, liveChecked } : { liveChecked })
      } else if (changed) {
        this.updateMeta({ live })
      }
    } catch {
    } finally {
      this.livePolling = false
    }
  }
}

export const chatStore = new ChatStore()
