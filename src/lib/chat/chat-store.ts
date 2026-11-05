import { chatEvents, USERNAME_MENTION_RULE_ID, type ChatMentionEvent, type PingMatch } from '@/lib/chat/chat-events'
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
import { loadMemberBadges, MEMBER_BADGES_REFRESH_MS, type MemberBadge } from '@/lib/rcw/member-badges'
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
  /** Shared chat: the channel the message was sent in, when it isn't this one. */
  source: SourceChannel | null
  /** OwO+ badge, shown after the Twitch badges. */
  memberBadge: MemberBadge | null
  mentionsSelf: boolean
  historical: boolean
  deleted: boolean
  /** Position in the channel's history; neighbours differ by one. */
  seq: number
  /** From a monitored or restricted user; only moderators see this. */
  suspicious?: SuspiciousStatus
  /** Built in the background without tokens or badges; rebuilt before it's shown. */
  unprepared?: true
}

/** A message AutoMod is holding; moderators tap it to approve or deny. */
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
  /** Announcements show the sender's badges. */
  badges: TwitchBadgeImage[]
  seq: number
  unprepared?: true
}

/** A channel in a shared chat session. */
export type SourceChannel = {
  login: string
  displayName: string
  /** Empty until the profile has loaded. */
  avatarUrl: string
}

export type ChatRow = ChatMessageRow | ChatNoticeRow | ChatAutomodRow

/** Someone seen talking in a channel this session. */
export type ChannelChatter = {
  login: string
  displayName: string
  lastSeenAt: number
  isBroadcaster: boolean
  isModerator: boolean
  isVip: boolean
}

/** Ping badges come from unread pings in the notification center, not from here. */
export type ChannelActivity = {
  unread: boolean
}

export type ChatMeta = {
  connected: boolean
  /** True once the reader has connected at least once this session. */
  hasConnected: boolean
  activity: Record<string, ChannelActivity>
  live: Record<string, TwitchLiveStream>
  /** The signed-in user's role in each channel, once Twitch has told us. */
  roles: Record<string, SelfChannelRole>
  /** Each channel's chat modes, once its ROOMSTATE has arrived. */
  modes: Record<string, ChatModes>
  /** Set when Twitch rejected the login; cleared when a new token arrives. */
  authError: string | null
}

/** A dismissible line above the composer about something we tried to send. */
export type ComposerNotice = { id: string; message: string }

export type ComposerState = {
  /** Oldest first; the composer shows the first one. */
  notices: ComposerNotice[]
  /** Set while we're banned or timed out in the channel. */
  block: SendBlock | null
}

export type SendFailure = 'empty' | 'not_connected' | 'too_fast' | 'too_many' | 'blocked'

export type SendResult = { ok: true } | { ok: false; reason: SendFailure; message: string }

/** What happened to a message after it left: Twitch echoed it back, or refused it. */
export type SendOutcome =
  | { type: 'echo'; channel: string; text: string; isAction: boolean }
  | { type: 'rejected'; channel: string; message: string }

type Room = {
  login: string
  roomId: string | null
  /** Newest first, ready for an inverted list. */
  rows: ChatRow[]
  /** Oldest first, waiting for the next flush. */
  pending: ChatRow[]
  ids: Set<string>
  /** Ids a moderator cleared from chat, so gap fills don't bring them back. */
  clearedIds: Set<string> | null
  dirty: boolean
  roomEmotes: ProviderEmotes | null
  catalog: EmoteCatalog | null
  badges: TwitchBadgeMap | null
  /** Null until Helix answers (or when signed out); the default "Cheer" set is used meanwhile. */
  cheermotes: CheermoteCatalog | null
  /** The 7TV emote set and user this room's live updates follow, if any. */
  sevenTvSubscription: { emoteSetId: string; userId: string } | null
  /** Last shared chat session seen: undefined before the first check, null when not sharing. */
  sharedChat: { sessionId: string; key: string } | null | undefined
  sharedChatCheckedAt: number
  historyRequested: boolean
  historyLoading: boolean
  /** When recent-messages last filled this room, to avoid hammering it on flaky connections. */
  historyFilledAt: number
  /** Chat saved from an earlier run is on screen, so failed history means there may be gaps. */
  restoredFromCache: boolean
  /** A "history unavailable" notice is showing; cleared when history next loads. */
  historyNoticeShown: boolean
  /** Rows changed since the last save to disk. */
  cacheDirty: boolean
  /** Rows changed while hidden; listeners hear about it when the app comes back. */
  notifyPending: boolean
  /** Some rows need tokens and badges: 'some' rows built while hidden, or 'all' after emotes changed. */
  unprepared: 'none' | 'some' | 'all'
  /** Ordered oldest to newest by last message, so the first key is evicted first. */
  chatters: Map<string, ChannelChatter>
  /** Snapshot for readers; rebuilt lazily after chatters change. */
  chatterList: ChannelChatter[] | null
  reloadingEmotes: boolean
  modes: ChatModes | null
  composer: ComposerState
  /** Lifts a timeout's send block once it ends. */
  blockTimer: ReturnType<typeof setTimeout> | null
  /** Last seq handed to a live row; counts up. */
  liveSeq: number
  /** Next seq for a history row; counts down, so history sits below live rows. */
  historySeq: number
}

/** Settings the store applies while building rows. */
const NO_FOLLOWER_EMOTES: readonly EmoteEntry[] = []

export type ChatStoreOptions = {
  recentMessages: boolean
  clearChat: boolean
  providers: { bttv: boolean; ffz: boolean; '7tv': boolean }
  zeroWidth: boolean
  /** Keep 7TV emotes that aren't listed on 7tv.app yet. */
  showUnlisted: boolean
  /** Follow 7TV's EventAPI to apply emote changes as they happen. */
  liveEmoteUpdates: boolean
  mentionPings: boolean
  pingRules: PingRule[]
  /** Moderators: show messages from monitored and restricted users. */
  showSuspiciousActivity: boolean
  /** Blocked users can't ping you or mark a channel unread. Their rows are hidden at display time. */
  hideBlockedUsers: boolean
  /** How long new messages wait before they're added to the list, so they render in batches. */
  flushIntervalMs: number
  /** Close the 7TV live update socket after this long in the background. Null keeps it open. */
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
/** Runs `pump()` while JS timers work; the native service's tick takes over in the background. */
const PUMP_INTERVAL_MS = 5_000
/** Incoming chat pumps too, but at most this often. */
const PUMP_THROTTLE_MS = 1_000
const FOREGROUND_HEARTBEAT_MS = 5_000
// Twitch PINGs us every ~5 minutes anyway; this only catches dead sockets sooner.
const BACKGROUND_HEARTBEAT_MS = 120_000
const FOREGROUND_SAVE_MS = 5 * 60_000
const BACKGROUND_SAVE_MS = 2 * 60_000
/** After this long away, live status is refreshed as soon as the app returns. */
const LIVE_STALE_MS = 30_000
const HISTORY_LIMIT = 150
const GAP_FILL_LIMIT = 100
const GAP_FILL_MIN_INTERVAL_MS = 20_000
/** Messages typed while reconnecting go out once connected, if that's within this long. */
const QUEUED_SEND_MS = 30_000
const MAX_QUEUED_SENDS = 5
const EMPTY_ROWS: ChatRow[] = []
const EMPTY_CHATTERS: ChannelChatter[] = []
// Per channel. Peepochat keeps 4096; a phone only needs a busy chat's regulars.
const CHATTER_CAP = 2000
// The chatter list re-sorts on every update, so tell readers at most once a second.
const CHATTER_NOTIFY_MS = 1000
const PROVIDER_NAMES = { '7tv': '7TV', bttv: 'BTTV', ffz: 'FFZ' } as const
const EMPTY_COMPOSER: ComposerState = { notices: [], block: null }
// A NOTICE this soon after a send is about that send.
const PENDING_SEND_MS = 5_000
/** How often the channel on screen re-checks its shared chat session. */
const SHARED_CHAT_POLL_MS = 60_000
/** An IRC ban line this soon after EventSub's version of it is a duplicate. */
const MOD_ACTION_DEDUPE_MS = 10_000
/** Cleared message ids kept per channel to stop gap fills re-adding them. */
const CLEARED_ID_CAP = 500
const AUTH_FAILED_MESSAGE = 'Your Twitch login has expired. Sign in again to chat.'
const AUTH_NOTICE_ID = 'auth-failed'

function timestampMs(value: string) {
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : Date.now()
}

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

/** Merges two newest-first lists, keeping each list's own order. */
/**
 * Whether two rows (or parts of them) hold the same plain data. Rows are
 * small trees of objects and arrays, so this stays cheap; anything deeper
 * than expected counts as different.
 */
function sameRowData(a: unknown, b: unknown, depth = 0): boolean {
  if (a === b) return true
  if (depth > 5 || typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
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
    if (!sameRowData((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], depth + 1)) return false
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
  level: TwitchSystemMessage['level'] = 'info'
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
  return a.every((emote, index) => emote.id === b[index]!.id && emote.code === b[index]!.code && emote.url === b[index]!.url)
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
  private channels: string[] = []
  private activeChannel = ''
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
  /** What's loaded so far; null before the first page. */
  private userEmotes: EmoteEntry[] | null = null
  private userEmotesLoad: Promise<EmoteEntry[]> | null = null
  private userEmotesFor: string | null = null
  /** Bumped on reset so an older fetch can't publish. */
  private userEmotesGen = 0
  private userEmoteListeners = new Set<() => void>()
  /** Per room id: follower emotes the user can use in that channel only. */
  private followerEmotes = new Map<string, EmoteEntry[]>()
  private followerEmoteLoads = new Map<string, Promise<void>>()
  private userEmotesFailures = 0
  private userEmotesRetry: ReturnType<typeof setTimeout> | null = null

  /** Badges of shared chat channels we haven't joined, by room id. */
  private sourceBadges = new Map<string, TwitchBadgeMap | 'loading'>()
  /** Shared chat channels' names and avatars, by user id. */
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
  private pumpTimer: ReturnType<typeof setInterval> | null = null
  private lastPumpAt = 0

  /** Whether Pocket is on screen. Hidden, the store skips rendering work. */
  private foreground = true
  private hiddenAt = 0

  private lastLivePollAt = 0
  private livePolling = false
  /** Channels covered by the last successful live poll, so only real offline→live changes fire. */
  private liveKnown = new Set<string>()

  /** Saved chat from disk, waiting for its room. Null until loaded. */
  private cached: Map<string, ChannelCache> | null = null
  private cacheLoad: Promise<void> | null = null
  private lastSaveAt = Date.now()
  /** Set when the reader has connected before, so the next connect is a reconnect. */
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
    roles: {},
    modes: {},
    authError: null,
  }
  private metaDirty = false
  private metaListeners = new Set<() => void>()

  // By login, so they survive a room being removed and added again.
  private roomListeners = new Map<string, Set<() => void>>()
  private chatterListeners = new Map<string, Set<() => void>>()
  private composerListeners = new Map<string, Set<() => void>>()
  private catalogListeners = new Map<string, Set<() => void>>()
  /** Set while prepareRows runs, so its rows are built in full. */
  private preparing: Room | null = null
  private blockedUnsubscribe: (() => void) | null = null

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
    this.pumpTimer ??= setInterval(() => this.pump(), PUMP_INTERVAL_MS)
    // Rows remember whether they pinged, so rebuild them when the block list changes.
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
    if (options.recentMessages && !previous.recentMessages) {
      for (const room of this.rooms.values()) {
        if (room.historyRequested) continue
        room.historyRequested = true
        void this.loadHistory(room, HISTORY_LIMIT, false)
      }
    }
    if (!providersChanged && !pingsChanged && previous.zeroWidth === options.zeroWidth) return

    if (providersChanged) {
      this.setGlobalCatalog(this.globalEmotes ? this.buildCatalog(null) : null)
      for (const room of this.rooms.values()) this.setCatalog(room, this.buildCatalog(room.roomEmotes))
    }
    for (const room of this.rooms.values()) this.rehydrate(room)
  }

  /** Drop emotes from providers the user turned off. */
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
    return buildEmoteCatalog(this.filterProviders(roomEmotes), this.filterProviders(this.globalEmotes))
  }

  /** Leave every channel and close both connections. */
  disconnect() {
    this.setAccount(null)
    this.setChannels([])
    this.queuedSends = []
  }

  /** Signed out: drop the connections and forget saved chat. */
  signOut() {
    this.disconnect()
    this.cached = new Map()
    clearChatCache()
  }

  /**
   * Close the sockets but keep chat in memory, e.g. when the background
   * service is stopped while Pocket is hidden. Coming back reconnects.
   */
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
        if (!room.roomId) continue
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
      this.liveKnown.clear()
      this.restartLivePolling()
      // Mention highlights depend on who's signed in (saved chat loads before that's known).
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
      this.liveKnown.delete(login)
      deleteChannelCache(login)
      // Getters now return empty snapshots.
      if (room) {
        notifyListeners(this.roomListeners, login)
        notifyListeners(this.chatterListeners, login)
        notifyListeners(this.composerListeners, login)
        notifyListeners(this.catalogListeners, login)
      }
      if (this.meta.activity[login] || this.meta.live[login] || this.meta.roles[login] || this.meta.modes[login]) {
        const { [login]: _activity, ...activity } = this.meta.activity
        const { [login]: _live, ...live } = this.meta.live
        const { [login]: _role, ...roles } = this.meta.roles
        const { [login]: _modes, ...modes } = this.meta.modes
        this.updateMeta({ activity, live, roles, modes })
      }
    }

    for (const login of next) {
      const room = this.ensureRoom(login)
      if (!room.historyRequested && this.options.recentMessages) {
        room.historyRequested = true
        void this.loadHistory(room, HISTORY_LIMIT, false)
      }
    }
    this.dropUnusedCache()
    if (this.meta.authError) {
      for (const login of added) this.pushComposerNotice(login, { id: AUTH_NOTICE_ID, message: this.meta.authError })
    }

    if (next.length === 0) {
      this.reader?.close()
      this.updateMeta({ connected: false })
    } else {
      this.reader?.setChannels(next)
    }
    this.restartLivePolling()
    this.syncEventSub()
  }

  setActiveChannel(login: string) {
    const normalized = normalizeChannelLogin(login)
    this.activeChannel = normalized
    if (this.foreground) this.markRead(normalized)
  }

  /** The channel on screen, or '' while Pocket is hidden. */
  get visibleChannel() {
    return this.foreground ? this.activeChannel : ''
  }

  /** Clears the channel's unread dot, and tells notifications it was seen (which clears its pings). */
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

  /**
   * Pocket came on screen or went away. Hidden, the store keeps reading chat,
   * spotting mentions and tracking live status, but skips rendering work.
   */
  setForeground(active: boolean) {
    const now = Date.now()
    const changed = active !== this.foreground
    this.foreground = active
    const heartbeat = active ? FOREGROUND_HEARTBEAT_MS : BACKGROUND_HEARTBEAT_MS
    this.reader?.setHeartbeatInterval(heartbeat)
    this.sender?.setHeartbeatInterval(heartbeat)

    if (!active) {
      if (changed) this.hiddenAt = now
      this.flushAll()
      this.saveCache(true)
      return
    }

    // 1. Show what's in memory right away.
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
    if (changed && this.activeChannel) this.markRead(this.activeChannel)
    // 2. Make sure the sockets are alive; gaps fill once the reader reconnects.
    this.reconnectIfNecessary()
    if (changed) {
      // Paused while away: reopen it and fetch what changed meanwhile.
      if (this.sevenTv.resume()) this.catchUpSevenTv()
      else this.sevenTv.ensureAlive()
      this.eventSub.resume()
    }
    if (now - this.lastLivePollAt > LIVE_STALE_MS) void this.pollLive()
    devChatLogger.debug('background:resume', { awayMs: changed && this.hiddenAt ? now - this.hiddenAt : 0 })
  }

  /** Reopen closed connections and check open ones with a PING. */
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
    if (this.account && this.channels.length > 0 && now - this.lastLivePollAt >= LIVE_POLL_MS) {
      void this.pollLive()
    }
    if (now - this.lastSaveAt >= (this.foreground ? FOREGROUND_SAVE_MS : BACKGROUND_SAVE_MS)) {
      this.saveCache(false)
    }
    if (!this.foreground) this.maybePauseSevenTv(now)
    if (this.foreground) {
      const active = this.rooms.get(this.activeChannel)
      if (active?.roomId && now - active.sharedChatCheckedAt >= SHARED_CHAT_POLL_MS) {
        void this.checkSharedChat(active, 'refresh')
      }
      if (now - this.memberBadgesAt >= MEMBER_BADGES_REFRESH_MS) this.refreshMemberBadges()
    }
  }

  private maybePump() {
    const now = Date.now()
    if (now - this.lastPumpAt >= PUMP_THROTTLE_MS) this.pump(now)
  }

  // ---------- subscriptions ----------

  /** Subscribing never creates a room; listeners hear about it once the channel is added. */
  subscribeRoom = (login: string, listener: () => void) =>
    addListener(this.roomListeners, normalizeChannelLogin(login), listener)

  getRows = (login: string): ChatRow[] => {
    const room = this.rooms.get(normalizeChannelLogin(login))
    if (!room) return EMPTY_ROWS
    // Rows built while hidden get their tokens and badges on first read.
    if (this.foreground && room.unprepared !== 'none') this.prepareRows(room)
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

  /** Hears when `getEmoteCatalog(login)` changes. */
  subscribeEmoteCatalog = (login: string, listener: () => void) =>
    addListener(this.catalogListeners, normalizeChannelLogin(login), listener)

  /** Hears when `getUserEmotes()` changes. */
  subscribeUserEmotes = (listener: () => void) => {
    this.userEmoteListeners.add(listener)
    return () => {
      this.userEmoteListeners.delete(listener)
    }
  }

  /** Twitch emotes the signed-in user can send, as loaded so far; null before anything has loaded. */
  getUserEmotes = (): readonly EmoteEntry[] | null => this.userEmotes

  /**
   * The channel's follower emotes the user can use there (they follow it).
   * Not in `getUserEmotes()` unless the user is also subscribed. Changes are
   * announced to `subscribeUserEmotes` listeners.
   */
  getFollowerEmotes = (login: string): readonly EmoteEntry[] => {
    const roomId = this.getRoomId(login)
    return (roomId && this.followerEmotes.get(roomId)) || NO_FOLLOWER_EMOTES
  }

  /** Loads `getFollowerEmotes(login)` once per channel and account; failures try again next call. */
  loadFollowerEmotes(login: string): Promise<void> {
    const account = this.account
    const roomId = this.getRoomId(login)
    if (!account || !roomId) return Promise.resolve()
    if (this.userEmotesFor !== account.id) this.resetUserEmotes(account.id)
    if (this.followerEmotes.has(roomId)) return Promise.resolve()
    const pending = this.followerEmoteLoads.get(roomId)
    if (pending) return pending

    const generation = this.userEmotesGen
    const load = fetchChannelFollowerEmotes(roomId, account.id, account.accessToken, account.clientId)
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
          }))
        )
        for (const listener of this.userEmoteListeners) listener()
      })
      .catch(() => {
        // Leave it unset so the next open tries again.
      })
      .finally(() => {
        if (this.followerEmoteLoads.get(roomId) === load) this.followerEmoteLoads.delete(roomId)
      })
    this.followerEmoteLoads.set(roomId, load)
    return load
  }

  getComposerState = (login: string): ComposerState =>
    this.rooms.get(normalizeChannelLogin(login))?.composer ?? EMPTY_COMPOSER

  /** Shows a notice above the composer. A notice with the same id replaces the old one. */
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

  /** Hears whether sent messages made it into chat. */
  onSendOutcome(listener: (outcome: SendOutcome) => void) {
    this.outcomeListeners.add(listener)
    return () => {
      this.outcomeListeners.delete(listener)
    }
  }

  /** A line in the channel's chat that only this device sees, like command feedback. */
  pushLocalNotice(login: string, text: string, level: TwitchSystemMessage['level'] = 'info') {
    const channel = normalizeChannelLogin(login)
    this.pushNotice(channel, systemNotice(channel, text, level))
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
    // New subs or follows can unlock Twitch emotes too; refetch them now if
    // something is showing them, else on next use.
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

  /** Third-party emote providers turned on in settings. */
  getEnabledProviders(): Readonly<ChatStoreOptions['providers']> {
    return this.options.providers
  }

  getGlobalEmotes(): ProviderEmotes | null {
    return this.filterProviders(this.globalEmotes)
  }

  /**
   * Twitch emotes the signed-in user can send (subs, follower, global).
   * Pages show up in `getUserEmotes()` as they load. After a failure, what
   * loaded stays and the next call tries again.
   */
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
    // Reuse entries across pages so completion's caches survive each page.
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
      const emotes = await fetchUserEmotes(account.id, account.accessToken, account.clientId, (soFar) => {
        // A retry starts from page one; don't shrink what's already shown.
        if (current() && soFar.length >= (this.userEmotes?.length ?? 0)) this.setUserEmotes(toEntries(soFar))
      })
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

  /** Try again later while something shows them; partial lists don't ask again on their own. */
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

  /** Forget user emotes (and any fetch in flight) and tell subscribers. */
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

  // ---------- sending ----------

  /** Sends a chat message, or says why it can't go out. Slash commands are handled by the composer. */
  send(
    login: string,
    text: string,
    options: { isAction?: boolean; replyParentMessageId?: string | null } = {}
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
    if (this.meta.authError) return { ok: false, reason: 'not_connected', message: this.meta.authError }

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

  /** Drops queued messages that waited too long, telling the composer. */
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

  /** The broadcaster, mods and VIPs get Twitch's higher rate limit. */
  private isPrivileged(channel: string) {
    const role = this.meta.roles[channel]
    return (
      this.account?.login.toLowerCase() === channel ||
      Boolean(role?.isBroadcaster || role?.isModerator || role?.isVip)
    )
  }

  // ---------- event handling ----------

  private handleReaderEvent(event: TwitchChatEvent) {
    // Chat arriving in the background is also a chance to do overdue work.
    if (!this.foreground) this.maybePump()
    switch (event.type) {
      case 'connected':
        this.updateMeta({ connected: true, hasConnected: true })
        // 3. Fill whatever we missed while disconnected.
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
        this.markDeleted(normalizeChannelLogin(event.event.channel), (row) => row.id === event.event.messageId)
        break
      case 'clear-chat': {
        const channel = normalizeChannelLogin(event.event.channel)
        const target = event.event.targetUserName?.toLowerCase()
        if (target) {
          this.markDeleted(channel, (row) => row.message.userName.toLowerCase() === target)
          const notice = createClearChatModActionMessage(event.event)
          if (notice && !this.hasAttributedModAction(channel, target)) this.pushNotice(channel, notice)
          if (target === this.account?.login.toLowerCase()) {
            this.applySelfRestriction(channel, event.event.banDurationSeconds)
          }
        } else {
          // Moderators keep their view, like in Peepochat.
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
        // A fresh session starts unblocked; Twitch will say again if we're banned.
        for (const room of this.rooms.values()) this.setSendBlock(room, null)
        this.flushQueuedSends()
        // Briefly join each channel so Twitch reports whether we're a mod there.
        this.sender?.probeSendStatus(this.channels)
        break
      case 'verified':
        this.flushQueuedSends()
        break
      case 'self-state':
        this.setSelfRole(normalizeChannelLogin(event.state.channel), event.state)
        break
      case 'system':
        // Replies to what we sent (slow mode, timeouts, duplicates). Like
        // Peepochat, these show above the composer rather than in chat.
        if (event.message.channel) this.handleSendNotice(event.message)
        break
      default:
        break
    }
  }

  /** Twitch rejected the token and the client stopped retrying: say so above every composer. */
  private handleAuthFailed() {
    if (this.meta.authError !== AUTH_FAILED_MESSAGE) this.updateMeta({ authError: AUTH_FAILED_MESSAGE })
    for (const login of this.channels) {
      this.pushComposerNotice(login, { id: AUTH_NOTICE_ID, message: AUTH_FAILED_MESSAGE })
    }
    // Queued messages would never go out.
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
    void loadRoomEmotes(roomId, room.login).then((emotes) => {
      if (this.rooms.get(room.login) !== room || room.roomId !== roomId) return
      room.roomEmotes = emotes
      this.setCatalog(room, this.buildCatalog(emotes))
      this.rehydrate(room)
      this.syncSevenTv(room)
    })
    this.loadChannelBadges(room)
    this.loadCheermotes(room)
    void this.checkSharedChat(room, 'join')
    this.syncEventSub()
  }

  private loadCheermotes(room: Room) {
    const account = this.account
    if (!account || !room.roomId) return
    void fetchCheermotes(room.roomId, account.accessToken, account.clientId)
      .then((cheermotes) => {
        if (this.rooms.get(room.login) !== room) return
        room.cheermotes = cheermotes
        if (this.roomHas(room, (row) => row.kind === 'chat' && (row.message.bits ?? 0) > 0)) this.rehydrate(room)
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
    void fetchChannelBadges(roomId, account.accessToken, account.clientId)
      .then((badges) => {
        if (this.rooms.get(room.login) !== room || room.roomId !== roomId) return
        room.badges = badges
        this.rehydrate(room)
      })
      .catch(() => {})
  }

  /**
   * Fill a room from recent-messages. Optional: it's often down, so it only
   * ever adds messages we don't already have and never blocks or replaces
   * what's in memory.
   *
   * `markGap`: after a reconnect, messages newer than what we had were missed
   * and count as unread. Not on first load: saved chat is from an earlier run,
   * and only live messages make a channel unread.
   */
  private async loadHistory(room: Room, limit: number, markGap: boolean) {
    if (!this.options.recentMessages || room.historyLoading) return
    room.historyLoading = true
    // Anything newer than this was missed. Taken now, before live chat resumes.
    const gapAfter = markGap ? this.newestChatTime(room) : null
    try {
      const outcome = await fetchRecentMessages(room.login, Math.min(this.maxRows, limit))
      if (this.rooms.get(room.login) !== room) return
      if (outcome.status !== 'success') {
        this.noteHistoryUnavailable(room, outcome.status === 'unavailable', markGap)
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
        gapAfter,
        true
      )
    } catch {
      // History is a nice-to-have; live chat still works without it.
    } finally {
      room.historyLoading = false
    }
  }

  /**
   * Tell the user history couldn't load, once until it next loads. Saved chat
   * or a reconnect means what's shown may have gaps, so say that too.
   */
  private noteHistoryUnavailable(room: Room, unavailable: boolean, afterReconnect: boolean) {
    if (room.historyNoticeShown) return
    room.historyNoticeShown = true
    let text = unavailable ? RECENT_MESSAGES_UNAVAILABLE_TEXT : RECENT_MESSAGES_ERROR_TEXT
    if (afterReconnect) text += ' Messages sent while you were disconnected may be missing.'
    else if (room.restoredFromCache) text += ' Showing chat saved from your last session, so there may be gaps.'
    this.pushNotice(room.login, systemNotice(room.login, text, 'warning'))
  }

  /** After a reconnect, fetch what each channel said while we were away. */
  private fillGaps() {
    if (!this.options.recentMessages) return
    const now = Date.now()
    for (const login of this.channels) {
      const room = this.rooms.get(login)
      if (!room || now - room.historyFilledAt < GAP_FILL_MIN_INTERVAL_MS) continue
      void this.loadHistory(room, GAP_FILL_LIMIT, true)
    }
  }

  /**
   * Slot saved or fetched messages into the room by time, skipping ones we
   * already have. Messages newer than `gapAfter` were missed while
   * disconnected: they count as unread and can fire mention events. Older
   * pings in `fetched` history are reported as `history` mentions.
   */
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

    // Renumber so neighbours still differ by one, keeping the newest seq.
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

  /** Remember what a room-wide clear removed, newest last, capped. */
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

  /** Record our role in a channel and resubscribe if mod access changed. */
  private setSelfRole(login: string, role: { isBroadcaster: boolean; isModerator: boolean; isVip: boolean }) {
    const current = this.meta.roles[login]
    const next = { isBroadcaster: role.isBroadcaster, isModerator: role.isModerator, isVip: role.isVip }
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

  /** Messages that arrived while we were disconnected: unread dots and mention events. */
  private noteGap(room: Room, rows: ChatRow[], after: number) {
    let unread = false
    for (const row of rows) {
      if (row.kind !== 'chat' || rowTime(row) <= after || this.isOwnMessage(row.message)) continue
      if (this.isHiddenUser(row.message)) continue
      unread = true
      if (row.mentionsSelf) this.emitMention(room.login, row.message, 'gap')
    }
    if (!unread || room.login === this.activeChannel || this.meta.activity[room.login]?.unread) return
    this.updateMeta({ activity: { ...this.meta.activity, [room.login]: { unread: true } } })
  }

  /**
   * Which ping a message sets off, if any: custom pings first, then a
   * username mention (Peepochat's order). Never the user's own messages.
   */
  private matchPing(message: TwitchChatMessage): PingMatch | null {
    const self = this.account?.login.toLowerCase() ?? null
    if (message.userName.toLowerCase() === self) return null
    if (this.isHiddenUser(message)) return null
    for (const rule of this.pingRules) {
      if (rule.regex.test(message.text)) return { ruleId: rule.id, pattern: rule.pattern, notify: rule.notify }
    }
    if (self && this.options.mentionPings && textMentionsLogin(message.text, self)) {
      return { ruleId: USERNAME_MENTION_RULE_ID, pattern: self, notify: true }
    }
    return null
  }

  /** A blocked user, while blocked users are hidden. */
  private isHiddenUser(message: { userId: string | null; userName: string }) {
    return this.options.hideBlockedUsers && blockedUsers.isBlocked(message.userId, message.userName)
  }

  private emitMention(channel: string, message: TwitchChatMessage, source: ChatMentionEvent['source']) {
    const ping = this.matchPing(message)
    if (!ping) return
    const event: ChatMentionEvent = {
      channel,
      message,
      ping,
      source,
      inBackground: !this.foreground,
      activeChannel: this.activeChannel,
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

  // ---------- saved chat ----------

  /** Read saved chat from disk. Call early on cold start so chat shows before the network. */
  restoreCache(): Promise<void> {
    this.cacheLoad ??= loadChannelCaches().then((caches) => {
      // Signed out while loading.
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
    // Saved chat is from an earlier run, so it shows dimmed like history
    // rather than as if Pocket never closed.
    const items = cache.items
      .slice(-this.maxRows)
      .flatMap((item): CachedItem[] => (item.kind === 'chat' ? [{ ...item, historical: true }] : []))
    this.mergeItems(room, items, null)
    if (items.length > 0) room.restoredFromCache = true
    // What's on screen already matches the file.
    room.cacheDirty = false
  }

  /** Forget saved chat for channels no longer in the list. */
  private dropUnusedCache() {
    if (!this.cached || this.channels.length === 0) return
    for (const login of this.cached.keys()) {
      if (this.channels.includes(login)) continue
      this.cached.delete(login)
      deleteChannelCache(login)
    }
  }

  /** Write changed rooms to disk. */
  saveCache(force: boolean) {
    const now = Date.now()
    if (!force && now - this.lastSaveAt < 1000) return
    this.lastSaveAt = now
    for (const login of this.channels) {
      const room = this.rooms.get(login)
      if (!room) continue
      this.flushRoom(room)
      if (!room.cacheDirty) continue
      room.cacheDirty = false
      // Only chat messages. System notices (chat mode summaries, mod actions,
      // command feedback) have per-run ids, so the next run would show them
      // again next to the fresh ones Twitch sends on join.
      const items: CachedItem[] = []
      for (let index = room.rows.length - 1; index >= 0; index -= 1) {
        const row = room.rows[index]!
        if (row.kind !== 'chat') continue
        items.push({ kind: 'chat', message: row.message, historical: row.historical, deleted: row.deleted })
      }
      saveChannelCache({ login, roomId: room.roomId, savedAt: now, items })
    }
  }

  private buildChatRow(
    room: Room,
    message: TwitchChatMessage,
    historical: boolean,
    seq: number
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
    // Hidden or not on screen: skip tokens and badges until someone looks.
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
    // Replies start with "@parent", which the reply header already shows.
    const first = tokens[0]
    if (
      message.reply &&
      first?.kind === 'mention' &&
      first.login === message.reply.parentUserName.toLowerCase()
    ) {
      tokens.shift()
    }
    const sourceRoomId = message.sourceRoomId ?? null
    // Shared chat: badges come from the room the message was sent in.
    const badgeMap = sourceRoomId ? this.badgesForRoom(sourceRoomId) : room.badges
    return {
      ...base,
      tokens,
      badges: this.resolveBadges(message.badges, badgeMap),
      source: sourceRoomId ? this.sourceChannel(sourceRoomId) : null,
      memberBadge: message.userId ? (this.memberBadges.get(message.userId) ?? null) : null,
    }
  }

  private resolveBadges(badges: readonly { set: string; version: string }[], map: TwitchBadgeMap | null) {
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
      return { kind: 'notice', id: message.id, message, tokens: [], badges: [], seq, unprepared: true }
    }
    const tokens = message.details
      ? tokenizeMessage(message.details, {
          twitchEmotes: message.detailsEmotes ?? [],
          catalog: room.catalog ?? this.globalCatalog,
          selfLogin: null,
          zeroWidth: this.options.zeroWidth,
        }).tokens
      : []
    const badges = message.event === 'announcement' ? this.resolveBadges(message.badges, room.badges) : []
    return { kind: 'notice', id: message.id, message, tokens, badges, seq }
  }

  /** Give rows built while hidden (or all rows, after emotes changed) their tokens and badges. */
  private prepareRows(room: Room) {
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
      // Keep rows that came out the same, so only the ones that changed
      // (say, the ones using a new emote) re-render.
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

  private ingestMessage(message: TwitchChatMessage, historical: boolean) {
    const login = normalizeChannelLogin(message.channel)
    if (!this.channels.includes(login)) return
    const room = this.ensureRoom(login)
    if (room.clearedIds?.has(message.id)) return
    if (room.ids.has(message.id)) {
      // EventSub got a monitored user's message first; IRC's copy has their color and flags.
      if (!historical) {
        this.updateRow(room, message.id, (row) =>
          row.kind === 'chat' && row.suspicious && !row.message.color
            ? { ...this.buildChatRow(room, message, false, row.seq), suspicious: row.suspicious }
            : row
        )
      }
      return
    }
    if (message.roomId && !room.roomId) this.setRoomId(room, message.roomId)

    const row = this.buildChatRow(room, message, historical, ++room.liveSeq)
    room.ids.add(row.id)
    this.observeChatters(room, message)
    room.pending.push(row)
    this.scheduleFlush()

    const own = this.isOwnMessage(message)
    if (!historical && own) {
      // The send connection leaves channels after probing, so Twitch won't
      // send it a new USERSTATE when we're modded or unmodded. Our own message
      // coming back on the read connection carries current roles, like Peepochat.
      const otherRoom = message.sourceRoomId && message.sourceRoomId !== (message.roomId ?? room.roomId)
      if (!otherRoom) this.setSelfRole(login, message.flags)
      if (this.pendingSend?.channel === login) this.pendingSend = null
      this.emitOutcome({ type: 'echo', channel: login, text: message.text, isAction: message.flags.isAction })
    }

    if (!historical && row.mentionsSelf) this.emitMention(login, message, 'live')

    // Only other people's live messages make a channel unread.
    if (!historical && !own && login !== this.activeChannel && !this.isHiddenUser(message)) {
      if (!this.meta.activity[login]?.unread) {
        this.meta = {
          ...this.meta,
          activity: { ...this.meta.activity, [login]: { unread: true } },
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
      this.notifyRoom(room)
    }
  }

  /**
   * Replaces (or, returning null, removes) the row with this id. Returns
   * false when the room doesn't have it.
   */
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

  // ---------- EventSub (AutoMod, mod actions, suspicious users) ----------

  /** Point EventSub at the current account, channels and roles. Cheap when nothing changed. */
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
      })
    )
  }

  private handleEventSub(notification: EventSubNotification) {
    if (!this.foreground) this.maybePump()
    const { event, type, messageId, timestamp } = notification
    const login = normalizeChannelLogin(
      notification.channelLogin || (typeof event.broadcaster_user_login === 'string' ? event.broadcaster_user_login : '')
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
        // IRC covers our own timeouts and bans; only it doesn't say when they're lifted.
        if (isSelf && (action.kind === 'untimeout' || action.kind === 'unban')) this.setSendBlock(room, null)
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
        // Replaces IRC's vaguer "being checked by mods" notice.
        this.dismissComposerNotice(login, `${login}:automod`)
        this.pushComposerNotice(login, { id: ownHeldNoticeId(login, held.messageId), message: OWN_HELD_NOTICE })
        return
      }
      case 'channel.chat.user_message_update': {
        const update = parseOwnHeldMessage(event)
        if (!update?.status) return
        this.dismissComposerNotice(login, ownHeldNoticeId(login, update.messageId))
        const message = ownHeldResultMessage(login, room.roomId, update.messageId, update.status, timestamp)
        if (message) this.pushNotice(login, message)
        return
      }
      case 'channel.suspicious_user.message': {
        if (!this.options.showSuspiciousActivity) return
        const parsed = parseSuspiciousMessage(event, login, room.roomId, timestamp)
        if (!parsed) return
        const { message, status } = parsed
        // A monitored user's message also comes over IRC; mark that copy instead.
        const marked = this.updateRow(room, message.id, (row) =>
          row.kind === 'chat' ? { ...row, suspicious: status } : row
        )
        // (updateRow flushed pending rows, so a miss means we don't have it.)
        if (marked) return
        this.ingestMessage(message, false)
        const index = room.pending.findIndex((row) => row.id === message.id)
        const row = room.pending[index]
        if (row?.kind === 'chat') room.pending[index] = { ...row, suspicious: status }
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
      return { kind: 'automod', id: message.id, message, tokens: [], badges: [], seq, unprepared: true }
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
      row.kind === 'automod' && row.message.status === 'pending' ? this.buildAutomodRow(room, message, row.seq) : row
    )
    if (replaced || room.ids.has(message.id)) return
    room.ids.add(message.id)
    room.pending.push(this.buildAutomodRow(room, message, ++room.liveSeq))
    this.scheduleFlush()
  }

  /**
   * A held message was dealt with. Approved and denied ones leave chat (an
   * approved one then arrives as a normal message), like in Peepochat;
   * expired ones stay, marked as such.
   */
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

  /** Drops IRC's "x was banned" lines that EventSub is about to replace with the moderator's name. */
  private removeAnonymousModActions(room: Room, targets: string[]) {
    if (targets.length === 0) return
    const isAnonymous = (row: ChatRow) =>
      row.kind === 'notice' && targets.some((name) => isAnonymousBanTimeoutSystemMessage(row.message, name))
    this.flushRoom(room)
    if (!room.rows.some(isAnonymous)) return
    room.rows = room.rows.filter((row) => {
      if (!isAnonymous(row)) return true
      room.ids.delete(row.id)
      return false
    })
    this.notifyRoom(room)
  }

  /** Whether EventSub just reported who timed out or banned this user. */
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

  // ---------- room modes ----------

  /**
   * Keeps the channel's chat modes and says so in chat: a summary when we
   * first join a room with modes on, then a line for each later change.
   */
  private applyRoomModes(room: Room, patch: TwitchChatModesPatch, complete: boolean) {
    const previous = room.modes
    const next = mergeChatModes(previous, patch)
    if (previous === null && !complete) return
    room.modes = next
    this.updateMeta({ modes: { ...this.meta.modes, [room.login]: next } })

    const lines = previous === null ? [formatChatModesSummary(next)] : describeChatModeChanges(previous, next)
    for (const line of lines) {
      if (line) this.pushNotice(room.login, systemNotice(room.login, line))
    }
  }

  // ---------- send outcomes ----------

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
      room.blockTimer = setTimeout(() => {
        room.blockTimer = null
        this.setSendBlock(room, null)
      }, Math.max(0, block.expiresAt - Date.now()))
    }
    const notices = block ? room.composer.notices : room.composer.notices.filter((entry) => entry.id !== timeoutNoticeId)
    this.setComposer(room, { notices, block })
  }

  /** We were timed out (with a duration) or banned in the channel. */
  private applySelfRestriction(channel: string, durationSeconds: number | null) {
    const room = this.rooms.get(channel)
    if (!room) return
    if (durationSeconds && durationSeconds > 0) {
      const message = selfTimeoutMessage(durationSeconds)
      this.setSendBlock(room, { kind: 'timeout', message, expiresAt: Date.now() + durationSeconds * 1000 })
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

    // A ban shows in the composer's placeholder instead.
    if (block?.kind === 'ban') return
    const lower = message.text.toLowerCase()
    const id = block
      ? `${channel}:timeout`
      : lower.includes('automod')
        ? `${channel}:automod`
        : message.id
    this.pushComposerNotice(channel, { id, message: message.text })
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

  /** Re-tokenize rows after emotes or badges finish loading. Rooms nobody is watching wait for `getRows`. */
  private rehydrate(room: Room) {
    this.flushRoom(room)
    if (room.rows.length === 0) return
    room.unprepared = 'all'
    if (!this.foreground) {
      room.notifyPending = true
      return
    }
    if (!this.isWatched(room)) return
    this.prepareRows(room)
    this.notifyRoom(room)
  }

  // ---------- shared chat ----------

  /** Badges for a shared chat room: from its room if we've joined it, otherwise fetched once. */
  private badgesForRoom(roomId: string): TwitchBadgeMap | null {
    for (const room of this.rooms.values()) {
      if (room.roomId === roomId) return room.badges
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

  /** Fetch names and avatars for shared chat channels we don't know yet. */
  private async loadSourceProfiles(ids: string[]): Promise<void> {
    const account = this.account
    const missing = ids.filter((id) => !this.sourceProfiles.has(id) && !this.sourceProfileFetches.has(id))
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
      // Ids Twitch didn't return stay in the fetch set, so they aren't asked for again.
      for (const user of users) this.sourceProfileFetches.delete(user.id)
    } catch {
      // Network trouble: try again on a later row. The badge is a plain circle meanwhile.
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

  /**
   * Says above the composer when a channel shares its chat, like Peepochat:
   * on join if it's already sharing, then whenever the session starts,
   * changes or ends.
   */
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
    // Found on join: "is sharing chat". Started or changed later: "is now sharing chat".
    const message = formatSharedChatNotice(participants, roomId, kind === 'join' ? 'active' : 'now')
    if (!message) return
    this.pushComposerNotice(room.login, {
      id: `shared-chat:${room.login}:${session.sessionId}${kind === 'join' ? '' : `:${key}`}`,
      message,
    })
  }

  // ---------- OwO+ badges ----------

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

  // ---------- 7TV live updates ----------

  /** Follow (or stop following) the room's 7TV emote set to match settings. */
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

  /** Long enough in the background: stop listening for 7TV changes until Pocket comes back. */
  private maybePauseSevenTv(now: number) {
    const after = this.options.sevenTvBackgroundPauseMs
    if (after === null || !this.hiddenAt || this.sevenTv.isPaused || now - this.hiddenAt < after) return
    this.sevenTv.pause()
    devChatLogger.debug('7tv:pause', { awayMs: now - this.hiddenAt })
  }

  /** After a pause, refetch each followed channel's 7TV emotes quietly, in case they changed. */
  private catchUpSevenTv() {
    for (const room of this.rooms.values()) {
      const roomId = room.roomId
      if (!roomId || !room.roomEmotes || !room.sevenTvSubscription) continue
      void fetchSevenTvRoomEmotes(roomId)
        .then((emotes) => {
          if (this.rooms.get(room.login) !== room || room.roomId !== roomId || !room.roomEmotes) return
          if (!sameEmotes(room.roomEmotes['7tv'], emotes)) this.setSevenTvEmotes(room, emotes)
          // The channel may have switched sets.
          this.syncSevenTv(room)
        })
        .catch(() => {})
    }
  }

  /** Swap the room's 7TV emotes and redraw chat, keeping the fetch cache in step. */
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
        if (this.options.showUnlisted || entry.listed !== false) notices.push(`${actor} added 7TV emote ${entry.code}`)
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
      // A 7TV user can link several platforms; only the Twitch one matters here.
      if (event.connectionIndex >= 0 && binding.connectionIndex !== event.connectionIndex) continue
      try {
        const set = await fetchSevenTvEmoteSet(roomId, event.emoteSetId)
        if (this.rooms.get(room.login) !== room || room.roomId !== roomId) continue
        this.setSevenTvEmotes(room, set.emotes)
        this.syncSevenTv(room)
        this.pushNotice(room.login, systemNotice(room.login, `${actor} switched 7TV emote set to ${set.name}`))
      } catch {
        // Keep the old set if the new one can't be fetched.
      }
    }
  }

  // ---------- flushing ----------

  private scheduleFlush() {
    // Timers don't run in the background; `pump()` flushes instead.
    if (this.flushTimer || !this.foreground) return
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null
      this.flushAll()
    }, this.options.flushIntervalMs)
  }

  private flushAll() {
    for (const room of this.rooms.values()) {
      // `dirty`: an earlier flush moved rows in without telling listeners.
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
    // Pending rows can outlive a prepareRows that ran before they flushed.
    if (room.unprepared === 'none' && incoming.some((row) => row.unprepared)) room.unprepared = 'some'
    this.replaceRows(room, incoming.concat(room.rows))
    room.dirty = true
  }

  /** Takes ownership of `rows`, which must be a fresh array. */
  private replaceRows(room: Room, rows: ChatRow[]) {
    if (rows.length > this.maxRows) {
      for (let index = this.maxRows; index < rows.length; index += 1) room.ids.delete(rows[index]!.id)
      rows.length = this.maxRows
    }
    room.rows = rows
    room.cacheDirty = true
  }

  private notifyRoom(room: Room) {
    room.dirty = false
    // Nobody's looking; say so when the app comes back.
    if (!this.foreground) {
      room.notifyPending = true
      return
    }
    notifyListeners(this.roomListeners, room.login)
  }

  /** Whether someone can see the room's rows right now. */
  private isWatched(room: Room) {
    return this.foreground && (this.roomListeners.get(room.login)?.size ?? 0) > 0
  }

  /** Build rows without tokens and badges for now; `getRows` fills them in on first read. */
  private shouldDefer(room: Room) {
    return this.preparing !== room && !this.isWatched(room)
  }

  private setCatalog(room: Room, catalog: EmoteCatalog) {
    room.catalog = catalog
    notifyListeners(this.catalogListeners, room.login)
  }

  /** The global catalog changed; rooms without their own catalog fall back to it. */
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

  // ---------- live status ----------

  /** Poll now; `pump()` keeps polling every minute after. */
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
      // Unchanged streams keep their object, so only changed channels re-render.
      const live: Record<string, TwitchLiveStream> = {}
      let changed = streams.length !== Object.keys(previous).length
      for (const stream of streams) {
        const same = sameStream(stream, previous[stream.login])
        live[stream.login] = same ? previous[stream.login]! : stream
        if (!same) changed = true
      }

      for (const stream of streams) {
        if (!this.liveKnown.has(stream.login) || this.meta.live[stream.login]) continue
        devChatLogger.debug('notify:live', { channel: stream.login, title: stream.title, inBackground: !this.foreground })
        chatEvents.emit('live', { channel: stream.login, stream, inBackground: !this.foreground })
      }
      for (const login of channels) this.liveKnown.add(login)
      if (changed) this.updateMeta({ live })
    } catch {
      // Keep the last known state on network errors.
    } finally {
      this.livePolling = false
    }
  }
}

export const chatStore = new ChatStore()
