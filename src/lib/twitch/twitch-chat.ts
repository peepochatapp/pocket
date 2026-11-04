import { devChatLogger, isDevIrcLoggingEnabled } from "@/lib/dev-logger";
import { closeSocket } from "@/lib/net/http";
import {
  type IrcTaggedLine,
  isIrcJoinLine,
  isIrcClearChatLine,
  isIrcClearMsgLine,
  isIrcNoticeLine,
  isIrcPongLine,
  isIrcPrivmsgLine,
  isIrcRoomStateLine,
  isIrcUsernoticeLine,
  isIrcUserStateLine,
  isIrcWelcomeLine,
  parseIrcJoinChannel,
  splitTaggedLine,
} from "@/lib/twitch/irc-line";
import { normalizeChannelLogin } from "@/lib/twitch/twitch-channel";
import { buildTwitchEmoteCdnUrl } from "@/lib/twitch/twitch-api";
import { codePointRangeResolver } from "@/lib/twitch/twitch-emote-positions";
export type TwitchChatModesPatch = Partial<{
  emoteOnly: boolean;
  subscribersOnly: boolean;
  followersOnly: boolean;
  followersOnlyMinutes: number;
  slowMode: boolean;
  slowModeSeconds: number;
  uniqueMode: boolean;
}>;
export type TwitchBadge = {
  set: string;
  version: string;
};
export type TwitchEmoteProvider = "twitch" | "bttv" | "ffz" | "7tv";
export type TwitchCheermoteMeta = {
  prefix: string;
  amount: number;
  color: string;
};
export type TwitchEmote = {
  id: string;
  code: string;
  provider: TwitchEmoteProvider;
  imageUrl: string;
  start: number;
  end: number;
  cheermote?: TwitchCheermoteMeta;
  overlays?: TwitchEmote[];
};
/** A Tier 2/3 subscriber GIF, covering `start..end` of the message text. */
export type TwitchChatGif = {
  id: string;
  url: string;
  start: number;
  end: number;
};
export function getEmoteConsumedEnd(emote: TwitchEmote): number {
  let end = emote.end;
  for (const overlay of emote.overlays ?? []) {
    end = Math.max(end, overlay.end);
  }
  return end + 1;
}
export type TwitchChatReply = {
  parentMessageId: string;
  threadRootMessageId: string;
  parentDisplayName: string;
  parentUserName: string;
  parentBody: string;
  parentColor: string | null;
};
export type TwitchNoticeActor = {
  userId: string | null;
  userName: string;
  displayName: string;
  color: string | null;
};
export type TwitchSystemModActionKind =
  | "timeout"
  | "ban"
  | "untimeout"
  | "unban"
  | "anonymous_timeout"
  | "anonymous_ban"
  | "suspicious_monitored"
  | "suspicious_restricted"
  | "suspicious_removed";
export type TwitchChatMessage = {
  id: string;
  channel: string;
  roomId: string | null;
  /**
   * Shared chat: the room the message was sent in, when that isn't this one.
   * `badges` are then the sender's badges in that room. Optional because
   * chat saved by older versions doesn't have it.
   */
  sourceRoomId?: string | null;
  userId: string | null;
  userName: string;
  displayName: string;
  text: string;
  color: string | null;
  receivedAt: string;
  badges: TwitchBadge[];
  badgeInfo: TwitchBadge[];
  emotes: TwitchEmote[];
  /** Optional for the same reason as `sourceRoomId`. */
  gifs?: TwitchChatGif[];
  reply: TwitchChatReply | null;
  bits: number | null;
  deletedAt: string | null;
  flags: {
    isBroadcaster: boolean;
    isModerator: boolean;
    isSubscriber: boolean;
    isVip: boolean;
    isFirst: boolean;
    isAction: boolean;
  };
};
export type TwitchSystemMessage = {
  id: string;
  channel: string | null;
  roomId: string | null;
  text: string;
  headline: string;
  details: string | null;
  detailsEmotes?: TwitchEmote[];
  receivedAt: string;
  event:
    | "subscription"
    | "raid"
    | "announcement"
    | "mod_action"
    | "connection"
    | "notice"
    | "status";
  level: "info" | "success" | "warning" | "error";
  accentColor: string | null;
  msgId: string | null;
  banDurationSeconds: number | null;
  actor: TwitchNoticeActor | null;
  target: TwitchNoticeActor | null;
  badges: TwitchBadge[];
  modActionKind: TwitchSystemModActionKind | null;
  viewerCount: number | null;
  cumulativeMonths: number | null;
  streakMonths: number | null;
  giftCount: number | null;
  subPlan: string | null;
  announcementTheme: string | null;
};
export const EMPTY_SYSTEM_MESSAGE_META = {
  msgId: null,
  banDurationSeconds: null,
  actor: null,
  target: null,
  badges: [],
  modActionKind: null,
  viewerCount: null,
  cumulativeMonths: null,
  streakMonths: null,
  giftCount: null,
  subPlan: null,
  announcementTheme: null,
} as const satisfies Pick<
  TwitchSystemMessage,
  | "msgId"
  | "banDurationSeconds"
  | "actor"
  | "target"
  | "badges"
  | "modActionKind"
  | "viewerCount"
  | "cumulativeMonths"
  | "streakMonths"
  | "giftCount"
  | "subPlan"
  | "announcementTheme"
>;
export type TwitchConnectionState = {
  connected: boolean;
  connecting: boolean;
  lastError: string | null;
};
export type TwitchChannelJoinState = {
  joined: boolean;
  joining: boolean;
};
export type TwitchRoomState = {
  channel: string;
  roomId: string | null;
  modes: TwitchChatModesPatch;
  isComplete: boolean;
};
export type TwitchSelfUserState = {
  channel: string;
  roomId: string | null;
  displayName: string;
  color: string | null;
  badges: TwitchBadge[];
  isBroadcaster: boolean;
  isModerator: boolean;
  isSubscriber: boolean;
  isVip: boolean;
};
export type TwitchClearMsgEvent = {
  channel: string;
  messageId: string;
  login: string | null;
  text: string | null;
};
export type TwitchClearChatEvent = {
  channel: string;
  targetUserName: string | null;
  targetUserId: string | null;
  banDurationSeconds: number | null;
};
export type TwitchChatEvent =
  | {
      type: "connected";
    }
  | {
      /** The socket answered the check `verifyConnection()` started. */
      type: "verified";
    }
  | {
      type: "connection-lost";
      reason: string;
    }
  | {
      type: "disconnected";
      reason: string | null;
    }
  | {
      type: "channel-joined";
      channel: string;
    }
  | {
      type: "channel-parted";
      channel: string;
    }
  | {
      type: "room-state";
      state: TwitchRoomState;
    }
  | {
      type: "self-state";
      state: TwitchSelfUserState;
    }
  | {
      type: "message";
      message: TwitchChatMessage;
    }
  | {
      type: "clear-msg";
      event: TwitchClearMsgEvent;
    }
  | {
      type: "clear-chat";
      event: TwitchClearChatEvent;
    }
  | {
      type: "system";
      message: TwitchSystemMessage;
    }
  | {
      type: "log";
      text: string;
    }
  | {
      type: "error";
      text: string;
    }
  | {
      /** Twitch rejected the token. The client stops until reconfigured. */
      type: "auth-failed";
      message: string;
    };
export type TwitchChatEventHandler = (event: TwitchChatEvent) => void;
const TWITCH_WS_URL = "wss://irc-ws.chat.twitch.tv:443";
const ANONYMOUS_NICK = `justinfan${Math.floor(10000 + Math.random() * 90000)}`;
const DEFAULT_HEARTBEAT_INTERVAL_MS = 5000;
const HEARTBEAT_PONG_TIMEOUT_MS = 4000;
/** How long a PONG may take when checking a socket after the app comes back. */
const VERIFY_PONG_TIMEOUT_MS = 10_000;
const CONNECT_TIMEOUT_MS = 15_000;
/**
 * A PONG this overdue means we weren't running (process frozen, or no tick
 * for a while), not that Twitch didn't answer. Longer than the background
 * service's 15s tick, so a dead socket is still caught while hidden.
 */
const FROZEN_AFTER_MS = 60_000;
const RECONNECT_DELAY_MS = 1000;
const MAX_RECONNECT_DELAY_MS = 30_000;
/** How often the client checks its deadlines while JS timers are running. */
const PUMP_INTERVAL_MS = 1000;
/** Twitch allows 20 JOINs per 10s for normal accounts. */
const JOIN_LIMIT = 20;
const JOIN_WINDOW_MS = 10_000;
/** Resend a JOIN with no echo after this long, doubling per attempt. */
const JOIN_RETRY_MS = 10_000;
const JOIN_RETRY_MAX_MS = 5 * 60_000;
const AUTH_FAILED_NOTICE =
  /^:\S+ NOTICE \* :(Login authentication failed|Improperly formatted auth.*)$/i;
export type TwitchChatConnectOptions = {
  accessToken?: string;
  nick?: string;
};
export type TwitchChatClientMode = "read" | "send";
/**
 * One Twitch IRC connection.
 *
 * Heartbeats, PONG timeouts and reconnects are deadlines checked by `pump()`
 * rather than JS timers, because Android pauses JS timers while the app is in
 * the background. A 1s timer pumps while timers run; in the background the
 * chat store pumps from the native service's tick and from incoming lines.
 */
export class TwitchChatClient {
  private ws: WebSocket | null = null;
  private desiredChannels = new Set<string>();
  private joinedChannels = new Set<string>();
  private connectOptions: TwitchChatConnectOptions = {};
  private handler: TwitchChatEventHandler;
  private pumpTimer: ReturnType<typeof setInterval> | null = null;
  private heartbeatIntervalMs = DEFAULT_HEARTBEAT_INTERVAL_MS;
  private lastPingAt = 0;
  /** When our unanswered PING went out, or null when nothing is outstanding. */
  private pingSentAt: number | null = null;
  private pongTimeoutMs = HEARTBEAT_PONG_TIMEOUT_MS;
  private connectStartedAt = 0;
  private reconnectAt: number | null = null;
  private reconnectAttempts = 0;
  /** A `verifyConnection()` PING is out and nothing has come back yet. */
  private verifying = false;
  private intentionalClose = false;
  private sessionOpen = false;
  private welcomeReceived = false;
  private mode: TwitchChatClientMode;
  private statusProbeChannels = new Set<string>();
  /** JOINs sent and not echoed yet. */
  private pendingJoins = new Map<string, { sentAt: number; attempts: number }>();
  /** When recent JOINs went out, for the rate limit. */
  private joinSentTimes: number[] = [];
  /** Token Twitch rejected; we don't reconnect with it again on our own. */
  private authFailedToken: string | null = null;
  constructor(
    handler: TwitchChatEventHandler,
    mode: TwitchChatClientMode = "read",
  ) {
    this.handler = handler;
    this.mode = mode;
  }
  private emit(event: TwitchChatEvent) {
    devChatLogger.debugLazy(() => ["event", summarizeChatEvent(event)]);
    this.handler(event);
  }
  open(options: TwitchChatConnectOptions = {}) {
    if (this.mode === "send") {
      this.openSendSession(options);
      return;
    }
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) {
      this.connectOptions = options;
      return;
    }
    this.connectOptions = options;
    if (this.isAuthBlocked(options)) {
      return;
    }
    this.intentionalClose = false;
    this.sessionOpen = true;
    this.welcomeReceived = false;
    this.joinedChannels.clear();
    this.openWebSocket(options);
  }
  openSendSession(options: TwitchChatConnectOptions) {
    if (this.mode !== "send") {
      return;
    }
    const token = options.accessToken?.trim();
    const nick = options.nick?.trim().toLowerCase();
    if (!token || !nick) {
      return;
    }
    this.connectOptions = options;
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) {
      return;
    }
    if (this.isAuthBlocked(options)) {
      return;
    }
    this.intentionalClose = false;
    this.sessionOpen = true;
    this.welcomeReceived = false;
    this.openWebSocket(options);
  }
  setChannels(channels: string[], options: TwitchChatConnectOptions = {}) {
    if (this.mode === "send") {
      this.openSendSession(options);
      return;
    }
    const normalized = [
      ...new Set(
        channels.flatMap((channel) => {
          const login = normalizeChannelLogin(channel);
          return login ? [login] : [];
        }),
      ),
    ];
    this.desiredChannels = new Set(normalized);
    this.connectOptions = options;
    if (!this.sessionOpen) {
      if (normalized.length === 0) {
        return;
      }
      this.open(options);
      return;
    }
    if (!this.isConnected || !this.welcomeReceived) {
      return;
    }
    this.syncJoins();
  }
  close() {
    this.intentionalClose = true;
    this.sessionOpen = false;
    if (this.mode === "read") {
      this.desiredChannels.clear();
    } else {
      this.statusProbeChannels.clear();
    }
    this.clearTimers();
    this.pendingJoins.clear();
    this.joinedChannels.clear();
    this.verifying = false;
    closeSocket(this.ws);
    this.ws = null;
  }
  connect(channel: string, options: TwitchChatConnectOptions = {}) {
    // An explicit connect retries even a token that failed before.
    this.authFailedToken = null;
    this.setChannels([channel], options);
  }
  /** True while `options` carries the token Twitch already rejected. */
  private isAuthBlocked(options: TwitchChatConnectOptions) {
    if (this.authFailedToken === null) {
      return false;
    }
    if ((options.accessToken?.trim() ?? "") === this.authFailedToken) {
      return true;
    }
    this.authFailedToken = null;
    return false;
  }
  disconnect() {
    this.close();
  }
  get isConnected() {
    return this.ws?.readyState === WebSocket.OPEN;
  }
  /** Signed in and ready for commands (Twitch sent its welcome). */
  get isReady() {
    return this.isConnected && this.welcomeReceived;
  }
  /** Checking whether a socket that looks open is really alive. */
  get isVerifying() {
    return this.verifying;
  }
  /** Wants to be connected, i.e. connected or on its way there. */
  get isSessionOpen() {
    return this.sessionOpen && !this.intentionalClose;
  }
  /** How often to PING while idle. Long in the background to save battery. */
  setHeartbeatInterval(ms: number) {
    this.heartbeatIntervalMs = Math.max(1000, ms);
  }
  probeSendStatus(channels: string[]) {
    if (
      this.mode !== "send" ||
      !this.ws ||
      this.ws.readyState !== WebSocket.OPEN
    ) {
      return;
    }
    for (const channel of channels) {
      const normalized = normalizeChannelLogin(channel);
      if (!normalized || this.statusProbeChannels.has(normalized)) {
        continue;
      }
      this.statusProbeChannels.add(normalized);
    }
    this.drainJoins(Date.now());
  }
  private completeStatusProbe(channel: string) {
    const normalized = normalizeChannelLogin(channel);
    if (!this.statusProbeChannels.delete(normalized)) {
      return;
    }
    this.pendingJoins.delete(normalized);
    if (this.joinedChannels.has(normalized)) {
      this.partChannel(normalized);
    }
  }
  sendMessage(
    channel: string,
    message: string,
    options: {
      replyParentMessageId?: string | null;
      isAction?: boolean;
    } = {},
  ): boolean {
    if (this.mode !== "send") {
      return false;
    }
    const normalized = normalizeChannelLogin(channel);
    const text = message.replace(/\r\n|[\r\n]/g, " ").trim();
    if (!text || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    const replyParentMessageId = options.replyParentMessageId?.trim();
    const replyTag = replyParentMessageId
      ? `@reply-parent-msg-id=${replyParentMessageId} `
      : "";
    const payload = options.isAction ? `\x01ACTION ${text}\x01` : text;
    this.ws.send(`${replyTag}PRIVMSG #${normalized} :${payload}`);
    return true;
  }
  private openWebSocket(options: TwitchChatConnectOptions) {
    const ws = new WebSocket(TWITCH_WS_URL);
    this.ws = ws;
    this.connectStartedAt = Date.now();
    this.pingSentAt = null;
    this.reconnectAt = null;
    this.startPumping();
    ws.addEventListener("open", () => {
      if (ws !== this.ws) {
        return;
      }
      const token = options.accessToken?.trim();
      const nick = options.nick?.trim().toLowerCase();
      const pass = token ? `oauth:${token}` : "oauth:anonymous";
      const resolvedNick = nick || ANONYMOUS_NICK;
      ws.send("CAP REQ :twitch.tv/tags twitch.tv/commands");
      ws.send(`PASS ${pass}`);
      ws.send(`NICK ${resolvedNick}`);
    });
    ws.addEventListener("message", (event) => {
      if (ws !== this.ws) {
        return;
      }
      const raw = event.data as string;
      for (const line of raw.split("\r\n")) {
        if (ws !== this.ws) {
          return;
        }
        if (line.length > 0) {
          this.handleLine(line);
        }
      }
    });
    ws.addEventListener("close", (event) => {
      if (ws !== this.ws) {
        return;
      }
      this.ws = null;
      this.handleSocketGone(event.reason || "Connection lost");
    });
    ws.addEventListener("error", () => {
      if (ws !== this.ws) {
        return;
      }
      this.emit({ type: "error", text: "WebSocket error" });
    });
  }
  /** The current socket closed or was given up on. */
  private handleSocketGone(reason: string) {
    this.welcomeReceived = false;
    this.pingSentAt = null;
    this.verifying = false;
    this.pendingJoins.clear();
    if (this.mode === "read") {
      const parted = [...this.joinedChannels];
      this.joinedChannels.clear();
      for (const channel of parted) {
        this.emit({ type: "channel-parted", channel });
      }
    } else {
      this.joinedChannels.clear();
      this.statusProbeChannels.clear();
    }
    if (!this.intentionalClose && this.sessionOpen) {
      this.emit({ type: "disconnected", reason });
      this.scheduleReconnect();
    } else {
      this.clearTimers();
      this.emit({ type: "disconnected", reason: null });
    }
  }
  /**
   * Stop waiting on the current socket and start over. A socket can look open
   * while dead (e.g. after the network changed in the background), and closing
   * it can take a long time, so it's detached first.
   */
  private dropSocket(reason: string, reconnectNow: boolean) {
    const ws = this.ws;
    this.ws = null;
    try {
      closeSocket(ws, 4000, reason);
    } catch {
      // Already closed.
    }
    this.emit({ type: "connection-lost", reason });
    if (reconnectNow) {
      this.reconnectAttempts = 0;
    }
    this.handleSocketGone(reason);
    if (reconnectNow) {
      this.reconnectAt = Date.now();
      this.pump();
    }
  }
  forceReconnect(reason = "Connection lost") {
    if (!this.sessionOpen || this.intentionalClose) {
      return;
    }
    this.dropSocket(reason, true);
  }
  /**
   * Make sure the socket is really alive: PING and expect a PONG within 10s,
   * otherwise reconnect. Used when the app returns to the foreground.
   */
  verifyConnection() {
    if (!this.sessionOpen || this.intentionalClose) {
      return;
    }
    const now = Date.now();
    if (!this.ws) {
      // Waiting out a reconnect delay; skip it.
      this.reconnectAttempts = 0;
      this.reconnectAt = now;
      this.pump(now);
      return;
    }
    if (this.ws.readyState !== WebSocket.OPEN || !this.welcomeReceived) {
      // Still connecting; the connect timeout covers a hang.
      return;
    }
    this.sendPing(now, VERIFY_PONG_TIMEOUT_MS);
    this.verifying = this.pingSentAt !== null;
  }
  /** Run anything that's due. Safe to call often. */
  pump(now = Date.now()) {
    if (!this.sessionOpen || this.intentionalClose) {
      return;
    }
    if (!this.ws) {
      if (this.reconnectAt !== null && now >= this.reconnectAt) {
        this.reconnectAt = null;
        this.reconnect();
      }
      return;
    }
    const state = this.ws.readyState;
    if (state === WebSocket.CONNECTING || (state === WebSocket.OPEN && !this.welcomeReceived)) {
      if (now - this.connectStartedAt > CONNECT_TIMEOUT_MS) {
        this.dropSocket("Connection timed out", false);
      }
      return;
    }
    if (state !== WebSocket.OPEN) {
      return;
    }
    this.drainJoins(now);
    if (this.pingSentAt !== null) {
      const waited = now - this.pingSentAt;
      if (waited <= this.pongTimeoutMs) {
        return;
      }
      if (waited > FROZEN_AFTER_MS) {
        // We were frozen (screen off, Doze) rather than unanswered; ask again.
        this.sendPing(now, VERIFY_PONG_TIMEOUT_MS);
        return;
      }
      this.emit({ type: "error", text: "No PONG from Twitch - reconnecting" });
      this.dropSocket("No PONG from Twitch", false);
      return;
    }
    if (now - this.lastPingAt >= this.heartbeatIntervalMs) {
      this.sendPing(now, HEARTBEAT_PONG_TIMEOUT_MS);
    }
  }
  private sendPing(now: number, timeoutMs: number) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return;
    }
    try {
      this.ws.send("PING :tmi.twitch.tv");
    } catch {
      this.dropSocket("Couldn't reach Twitch", false);
      return;
    }
    this.lastPingAt = now;
    this.pingSentAt = now;
    this.pongTimeoutMs = timeoutMs;
  }
  private reconnect() {
    this.welcomeReceived = false;
    if (this.mode === "send") {
      this.openSendSession(this.connectOptions);
      return;
    }
    this.joinedChannels.clear();
    this.open(this.connectOptions);
  }
  private syncJoins() {
    const desired = this.desiredChannels;
    for (const channel of this.joinedChannels) {
      if (!desired.has(channel)) {
        this.partChannel(channel);
      }
    }
    // A pending one is PARTed when its echo arrives.
    for (const channel of this.pendingJoins.keys()) {
      if (!desired.has(channel)) {
        this.pendingJoins.delete(channel);
      }
    }
    this.drainJoins(Date.now());
  }
  /** Channels this connection should be in: chat to read, or send-status probes. */
  private wantsChannel(channel: string) {
    return this.mode === "read"
      ? this.desiredChannels.has(channel)
      : this.statusProbeChannels.has(channel);
  }
  /** Sends due JOINs within Twitch's rate limit; the rest wait for a later pump. */
  private drainJoins(now: number) {
    if (!this.isReady) {
      return;
    }
    const wanted =
      this.mode === "read" ? this.desiredChannels : this.statusProbeChannels;
    this.joinSentTimes = this.joinSentTimes.filter(
      (sentAt) => now - sentAt < JOIN_WINDOW_MS,
    );
    for (const channel of wanted) {
      if (this.joinSentTimes.length >= JOIN_LIMIT) {
        return;
      }
      if (this.joinedChannels.has(channel)) {
        continue;
      }
      const pending = this.pendingJoins.get(channel);
      if (pending) {
        const wait = Math.min(
          JOIN_RETRY_MS * 2 ** (pending.attempts - 1),
          JOIN_RETRY_MAX_MS,
        );
        if (now - pending.sentAt < wait) {
          continue;
        }
      }
      this.joinChannel(channel, now, (pending?.attempts ?? 0) + 1);
    }
  }
  private joinChannel(channel: string, now: number, attempts: number) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return;
    }
    this.ws.send(`JOIN #${channel}`);
    this.pendingJoins.set(channel, { sentAt: now, attempts });
    this.joinSentTimes.push(now);
    if (attempts === 1) {
      this.emit({ type: "log", text: `Joining #${channel}…` });
    }
  }
  private partChannel(channel: string) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.joinedChannels.delete(channel);
      this.emit({ type: "channel-parted", channel });
      return;
    }
    this.ws.send(`PART #${channel}`);
    this.joinedChannels.delete(channel);
    this.emit({ type: "channel-parted", channel });
    this.emit({ type: "log", text: `Left #${channel}` });
  }
  private markChannelJoined(channel: string) {
    this.pendingJoins.delete(channel);
    if (this.joinedChannels.has(channel)) {
      return;
    }
    if (!this.wantsChannel(channel)) {
      // Dropped from the list before Twitch confirmed the JOIN.
      this.ws?.send(`PART #${channel}`);
      return;
    }
    this.joinedChannels.add(channel);
    this.emit({ type: "channel-joined", channel });
    this.emit({ type: "log", text: `Joined #${channel}` });
  }
  private handleLine(raw: string) {
    const ircLogging = isDevIrcLoggingEnabled();
    if (ircLogging) {
      devChatLogger.debug("irc:line", raw);
    }
    // Any line proves the socket is alive.
    this.pingSentAt = null;
    if (this.verifying) {
      this.verifying = false;
      this.emit({ type: "verified" });
    }
    if (raw.startsWith("PING")) {
      if (ircLogging) {
        devChatLogger.debug("irc:kind", "ping");
      }
      this.ws?.send(raw.replace("PING", "PONG"));
      return;
    }
    const tagged = raw.startsWith("@") ? splitTaggedLine(raw) : null;
    const rest = tagged?.rest ?? raw;
    // Nearly every line is chat, and no other command below matches one.
    if (isIrcPrivmsgLine(rest)) {
      if (ircLogging) {
        devChatLogger.debug("irc:kind", "privmsg");
      }
      const message = tagged ? parsePrivmsg(tagged) : null;
      if (message) {
        this.emit({ type: "message", message });
      } else {
        devChatLogger.warn("irc:parse-failed", "PRIVMSG", raw);
      }
      return;
    }
    const authFailure = rest.match(AUTH_FAILED_NOTICE);
    if (authFailure) {
      this.handleAuthFailed(authFailure[1]);
      return;
    }
    if (/^:\S+ RECONNECT(?:\s|$)/.test(rest)) {
      // Twitch is about to restart this server.
      this.forceReconnect("Twitch asked to reconnect");
      return;
    }
    if (isIrcPongLine(rest)) {
      if (ircLogging) {
        devChatLogger.debug("irc:kind", "pong");
      }
      return;
    }
    if (isIrcWelcomeLine(rest)) {
      if (ircLogging) {
        devChatLogger.debug("irc:kind", "welcome");
      }
      this.welcomeReceived = true;
      this.reconnectAttempts = 0;
      this.lastPingAt = Date.now();
      this.emit({ type: "connected" });
      if (this.mode === "read") {
        this.syncJoins();
      }
      return;
    }
    if (isIrcJoinLine(rest)) {
      if (ircLogging) {
        devChatLogger.debug("irc:kind", "join");
      }
      const channel = parseIrcJoinChannel(rest);
      if (channel) {
        this.markChannelJoined(normalizeChannelLogin(channel));
      } else {
        devChatLogger.warn("irc:parse-failed", "JOIN", raw);
      }
      return;
    }
    if (isIrcRoomStateLine(rest)) {
      if (ircLogging) {
        devChatLogger.debug("irc:kind", "roomstate");
      }
      const state = tagged ? parseRoomState(tagged) : null;
      if (state) {
        this.emit({ type: "room-state", state });
      } else {
        devChatLogger.warn("irc:parse-failed", "ROOMSTATE", raw);
      }
      return;
    }
    if (isIrcUserStateLine(rest)) {
      if (ircLogging) {
        devChatLogger.debug("irc:kind", "userstate");
      }
      const state = tagged ? parseUserState(tagged) : null;
      if (state) {
        this.emit({ type: "self-state", state });
        if (this.mode === "send") {
          this.completeStatusProbe(state.channel);
        }
      } else {
        devChatLogger.warn("irc:parse-failed", "USERSTATE", raw);
      }
      return;
    }
    if (isIrcUsernoticeLine(rest)) {
      if (ircLogging) {
        devChatLogger.debug("irc:kind", "usernotice");
      }
      const message = tagged ? parseUserNotice(tagged) : null;
      if (message) {
        this.emit({ type: "system", message });
      } else {
        devChatLogger.warn("irc:parse-failed", "USERNOTICE", raw);
      }
      return;
    }
    if (isIrcClearMsgLine(rest)) {
      if (ircLogging) {
        devChatLogger.debug("irc:kind", "clearmsg");
      }
      const clearMsg = tagged ? parseClearMsg(tagged) : null;
      if (clearMsg) {
        this.emit({ type: "clear-msg", event: clearMsg });
      } else {
        devChatLogger.warn("irc:parse-failed", "CLEARMSG", raw);
      }
      return;
    }
    if (isIrcClearChatLine(rest)) {
      if (ircLogging) {
        devChatLogger.debug("irc:kind", "clearchat");
      }
      const clearChat = tagged ? parseClearChat(tagged) : null;
      if (clearChat) {
        this.emit({ type: "clear-chat", event: clearChat });
      } else {
        devChatLogger.warn("irc:parse-failed", "CLEARCHAT", raw);
      }
      return;
    }
    if (isIrcNoticeLine(rest)) {
      if (ircLogging) {
        devChatLogger.debug("irc:kind", "notice");
      }
      const noticeMessage = tagged ? parseNotice(tagged) : null;
      if (noticeMessage) {
        this.emit({ type: "system", message: noticeMessage });
        if (this.mode === "send" && noticeMessage.channel) {
          this.completeStatusProbe(noticeMessage.channel);
        }
        if (this.mode === "read") {
          this.emit({ type: "log", text: noticeMessage.text });
        }
      } else {
        const noticeText = raw.split(" :").pop() ?? raw;
        devChatLogger.warn("irc:parse-failed", "NOTICE", raw);
        this.emit({ type: "log", text: noticeText });
      }
      return;
    }
    devChatLogger.warn("irc:unhandled", raw);
  }
  /** Stop for good with this token: reconnecting would just fail again. */
  private handleAuthFailed(message: string) {
    devChatLogger.warn("irc:auth-failed", this.mode, message);
    this.authFailedToken = this.connectOptions.accessToken?.trim() ?? "";
    this.intentionalClose = true;
    this.sessionOpen = false;
    const ws = this.ws;
    this.ws = null;
    closeSocket(ws);
    this.handleSocketGone(message);
    this.emit({ type: "auth-failed", message });
  }
  private startPumping() {
    if (this.pumpTimer) {
      return;
    }
    this.pumpTimer = setInterval(() => this.pump(), PUMP_INTERVAL_MS);
  }
  private scheduleReconnect() {
    if (!this.sessionOpen || this.intentionalClose) return;
    if (this.mode === "read" && this.desiredChannels.size === 0) return;
    const delay = Math.min(
      RECONNECT_DELAY_MS * 2 ** this.reconnectAttempts,
      MAX_RECONNECT_DELAY_MS,
    );
    this.reconnectAttempts += 1;
    this.reconnectAt = Date.now() + delay;
    this.startPumping();
    this.emit({
      type: "log",
      text: `Reconnecting in ${Math.round(delay / 1000)}s...`,
    });
  }
  private clearTimers() {
    if (this.pumpTimer) {
      clearInterval(this.pumpTimer);
      this.pumpTimer = null;
    }
    this.reconnectAt = null;
    this.pingSentAt = null;
  }
}
export function parseIrcPrivmsg(raw: string): TwitchChatMessage | null {
  if (!raw.startsWith("@")) return null;
  const tagged = splitTaggedLine(raw);
  if (!tagged) return null;
  return parsePrivmsg(tagged);
}
function parsePrivmsg(tagged: IrcTaggedLine): TwitchChatMessage | null {
  const { tags, rest } = tagged;
  const prefixMatch = rest.match(
    /^:([^!\s]+)(?:!\S+)? PRIVMSG #(\S+)(?:\s(.*))?$/s,
  );
  if (!prefixMatch) return null;
  const userName = prefixMatch[1];
  const channel = prefixMatch[2];
  let messageText = prefixMatch[3] ?? "";
  if (messageText.startsWith(":")) {
    messageText = messageText.slice(1);
  }
  const isAction =
    messageText.startsWith("\x01ACTION ") && messageText.endsWith("\x01");
  if (isAction) {
    messageText = messageText.slice(8, -1);
  }
  const roomId = tags.get("room-id") || null;
  const source = resolveSharedChatSource(tags, roomId);
  const parsedEmotes = parseEmotesTag(tags.get("emotes") ?? "", messageText);
  const parsedGifs = parseGifsTag(tags.get("gifs") ?? "", messageText);
  const displayName =
    decodeTagValue(tags.get("display-name") || "") || userName;
  const color = tags.get("color") || null;
  const id = tags.get("id") || stableMessageId(channel, userName, messageText);
  const userId = tags.get("user-id") || null;
  const reply = parseReplyTag(tags);
  const receivedAt = parseMessageReceivedAt(tags);
  // In shared chat the mod/sub/vip tags describe this room, but the badges
  // shown are from the room the message came from, so read roles from those.
  const fromOtherRoom = Boolean(source.sourceRoomId);
  const hasBadge = (...sets: string[]) =>
    source.badges.some((badge) => sets.includes(badge.set));
  return {
    id,
    channel,
    roomId,
    sourceRoomId: source.sourceRoomId,
    userId,
    userName,
    displayName,
    text: messageText,
    color,
    receivedAt,
    badges: source.badges,
    badgeInfo: source.badgeInfo,
    emotes: parsedEmotes,
    gifs: parsedGifs,
    reply,
    bits: parseOptionalInt(tags.get("bits")),
    deletedAt: null,
    flags: {
      isBroadcaster: hasBadge("broadcaster"),
      isModerator: fromOtherRoom ? hasBadge("moderator") : tags.get("mod") === "1",
      isSubscriber: fromOtherRoom
        ? hasBadge("subscriber", "founder")
        : tags.get("subscriber") === "1",
      isVip: fromOtherRoom ? hasBadge("vip") : tags.has("vip"),
      isFirst: tags.get("first-msg") === "1",
      isAction,
    },
  };
}
/**
 * Shared chat sends each message to every room in the session, tagged with
 * the room it came from and the sender's badges there.
 */
function resolveSharedChatSource(
  tags: Map<string, string>,
  roomId: string | null,
): {
  sourceRoomId: string | null;
  badges: TwitchBadge[];
  badgeInfo: TwitchBadge[];
} {
  const currentRoomId = roomId?.trim() ?? "";
  const sourceRoomId = (tags.get("source-room-id") ?? "").trim();
  const badges = parseBadgesTag(tags.get("badges") ?? "");
  const badgeInfo = parseBadgesTag(tags.get("badge-info") ?? "");
  if (!sourceRoomId || !currentRoomId || sourceRoomId === currentRoomId) {
    return { sourceRoomId: null, badges, badgeInfo };
  }
  const sourceBadges = parseBadgesTag(tags.get("source-badges") ?? "");
  const sourceBadgeInfo = parseBadgesTag(tags.get("source-badge-info") ?? "");
  return {
    sourceRoomId,
    badges: sourceBadges.length > 0 ? sourceBadges : badges,
    badgeInfo: sourceBadgeInfo.length > 0 ? sourceBadgeInfo : badgeInfo,
  };
}
function decodeGifsTagValue(raw: string): string {
  const unescaped = decodeTagValue(raw);
  if (!/%7[Cc]/.test(unescaped)) return unescaped;
  try {
    return decodeURIComponent(unescaped);
  } catch {
    return unescaped;
  }
}
/** The `gifs` tag: `start-end|id|url`, comma separated, positions in code points. */
export function parseGifsTag(raw: string, text: string): TwitchChatGif[] {
  if (!raw) return [];
  const gifs: TwitchChatGif[] = [];
  const toUtf16 = codePointRangeResolver(text);
  const pattern = /(\d+)-(\d+)\|([^|,]+)\|(https?:\/\/[^,]*)/g;
  for (const match of decodeGifsTagValue(raw).matchAll(pattern)) {
    const parsedStart = Number.parseInt(match[1]!, 10);
    const parsedEnd = Number.parseInt(match[2]!, 10);
    const id = match[3]?.trim() ?? "";
    const url = match[4]?.trim() ?? "";
    if (!id || !url || !Number.isFinite(parsedStart) || !Number.isFinite(parsedEnd)) {
      continue;
    }
    const range = toUtf16(parsedStart, parsedEnd);
    if (!range) continue;
    gifs.push({ id, url, start: range.start, end: range.end });
  }
  return gifs.sort((a, b) => a.start - b.start);
}
function parseClearMsg(tagged: IrcTaggedLine): TwitchClearMsgEvent | null {
  const match = tagged.rest.match(/^:\S+ CLEARMSG #(\S+)(?:\s(.*))?$/s);
  if (!match) return null;
  const messageId = tagged.tags.get("target-msg-id")?.trim();
  if (!messageId) return null;
  let text = match[2] ?? "";
  if (text.startsWith(":")) {
    text = text.slice(1);
  }
  return {
    channel: match[1],
    messageId,
    login: tagged.tags.get("login")?.trim() || null,
    text: text || null,
  };
}
function parseClearChat(tagged: IrcTaggedLine): TwitchClearChatEvent | null {
  const match = tagged.rest.match(/^:\S+ CLEARCHAT #(\S+)(?:\s:(\S+))?$/);
  if (!match) return null;
  const banDurationRaw = tagged.tags.get("ban-duration");
  const banDurationSeconds =
    banDurationRaw && banDurationRaw.length > 0
      ? Number.parseInt(banDurationRaw, 10)
      : null;
  return {
    channel: match[1],
    targetUserName: match[2]?.trim() || null,
    targetUserId: tagged.tags.get("target-user-id")?.trim() || null,
    banDurationSeconds:
      banDurationSeconds !== null && Number.isFinite(banDurationSeconds)
        ? banDurationSeconds
        : null,
  };
}
export function createClearChatModActionMessage(
  event: TwitchClearChatEvent,
  receivedAt = new Date().toISOString(),
): TwitchSystemMessage | null {
  const targetUserName = event.targetUserName?.trim();
  if (!targetUserName) {
    return null;
  }
  const channel = normalizeChannelLogin(event.channel);
  const durationSeconds = event.banDurationSeconds;
  const isTimeout =
    durationSeconds != null &&
    Number.isFinite(durationSeconds) &&
    durationSeconds > 0;
  const text = isTimeout
    ? `${targetUserName} was timed out for ${durationSeconds}s.`
    : `${targetUserName} was banned.`;
  const targetDisplayName = targetUserName;
  const targetLogin = targetUserName.toLowerCase();
  return {
    id: stableSystemMessageId(channel, "mod_action", text),
    channel,
    roomId: null,
    text,
    headline: text,
    details: null,
    receivedAt,
    event: "mod_action",
    level: "info",
    accentColor: null,
    ...EMPTY_SYSTEM_MESSAGE_META,
    banDurationSeconds: isTimeout ? durationSeconds : null,
    modActionKind: isTimeout ? "anonymous_timeout" : "anonymous_ban",
    target: {
      userId: event.targetUserId?.trim() || null,
      userName: targetLogin,
      displayName: targetDisplayName,
      color: null,
    },
  };
}
export type TwitchModerateActionKind =
  "timeout" | "ban" | "untimeout" | "unban";
export type TwitchModerateActionMessageInput = {
  channelLogin: string;
  roomId?: string | null;
  action: TwitchModerateActionKind;
  moderatorUserId?: string | null;
  moderatorUserName: string;
  moderatorDisplayName: string;
  targetUserId?: string | null;
  targetUserName: string;
  targetDisplayName: string;
  banDurationSeconds?: number | null;
  messageId?: string | null;
  receivedAt?: string;
};
function moderateActionDisplayName(
  displayName: string,
  userName: string,
): string {
  const display = displayName.trim();
  if (display) return display;
  return userName.trim();
}
export function isAnonymousBanTimeoutSystemMessage(
  message: TwitchSystemMessage,
  targetUserName: string,
): boolean {
  if (message.event !== "mod_action" || message.actor) {
    return false;
  }
  const target = targetUserName.trim().toLowerCase();
  if (!target) {
    return false;
  }
  const text = message.text.trim().toLowerCase();
  if (text === `${target} was banned.`) {
    return true;
  }
  const timeoutPrefix = `${target} was timed out for `;
  return text.startsWith(timeoutPrefix) && / for \d+s\.$/.test(text);
}
export function createModerateActionMessage(
  input: TwitchModerateActionMessageInput,
): TwitchSystemMessage | null {
  const channel = normalizeChannelLogin(input.channelLogin);
  const moderator = moderateActionDisplayName(
    input.moderatorDisplayName,
    input.moderatorUserName,
  );
  const target = moderateActionDisplayName(
    input.targetDisplayName,
    input.targetUserName,
  );
  if (!channel || !moderator || !target) {
    return null;
  }
  let text: string;
  let banDurationSeconds: number | null = null;
  switch (input.action) {
    case "timeout": {
      const durationSeconds = input.banDurationSeconds;
      if (
        durationSeconds != null &&
        Number.isFinite(durationSeconds) &&
        durationSeconds > 0
      ) {
        banDurationSeconds = Math.floor(durationSeconds);
        text = `${moderator} timed out ${target} for ${banDurationSeconds}s.`;
      } else {
        text = `${moderator} timed out ${target}.`;
      }
      break;
    }
    case "ban":
      text = `${moderator} banned ${target}.`;
      break;
    case "untimeout":
      text = `${moderator} removed ${target}'s timeout.`;
      break;
    case "unban":
      text = `${moderator} unbanned ${target}.`;
      break;
    default:
      return null;
  }
  const receivedAt = input.receivedAt ?? new Date().toISOString();
  const id = input.messageId?.trim()
    ? `${channel}:eventsub:mod_action:${input.messageId.trim()}`
    : stableSystemMessageId(channel, "mod_action", text);
  return {
    id,
    channel,
    roomId: input.roomId ?? null,
    text,
    headline: text,
    details: null,
    receivedAt,
    event: "mod_action",
    level: "info",
    accentColor: null,
    ...EMPTY_SYSTEM_MESSAGE_META,
    banDurationSeconds,
    modActionKind: input.action,
    actor: {
      userId: input.moderatorUserId?.trim() || null,
      userName: input.moderatorUserName.trim().toLowerCase(),
      displayName: moderator,
      color: null,
    },
    target: {
      userId: input.targetUserId?.trim() || null,
      userName: input.targetUserName.trim().toLowerCase(),
      displayName: target,
      color: null,
    },
  };
}
function parseRoomState(tagged: IrcTaggedLine): TwitchRoomState | null {
  const match = tagged.rest.match(/^:tmi\.twitch\.tv ROOMSTATE #(\S+)$/);
  if (!match) return null;
  const tags = tagged.tags;
  const hasEmoteOnly = tags.has("emote-only");
  const hasSubsOnly = tags.has("subs-only");
  const hasFollowersOnly = tags.has("followers-only");
  const hasR9k = tags.has("r9k");
  const hasSlow = tags.has("slow");
  const modes: TwitchChatModesPatch = {};
  if (hasEmoteOnly) {
    modes.emoteOnly = tags.get("emote-only") === "1";
  }
  if (hasSubsOnly) {
    modes.subscribersOnly = tags.get("subs-only") === "1";
  }
  if (hasFollowersOnly) {
    const value = Number(tags.get("followers-only"));
    if (Number.isFinite(value)) {
      modes.followersOnly = value >= 0;
      modes.followersOnlyMinutes = value > 0 ? value : 0;
    }
  }
  if (hasR9k) {
    modes.uniqueMode = tags.get("r9k") === "1";
  }
  if (hasSlow) {
    const value = Number(tags.get("slow"));
    if (Number.isFinite(value)) {
      modes.slowMode = value > 0;
      modes.slowModeSeconds = value > 0 ? value : 0;
    }
  }
  return {
    channel: match[1],
    roomId: tags.get("room-id") || null,
    modes,
    isComplete:
      hasEmoteOnly && hasSubsOnly && hasFollowersOnly && hasR9k && hasSlow,
  };
}
function parseUserState(tagged: IrcTaggedLine): TwitchSelfUserState | null {
  const match = tagged.rest.match(/^:tmi\.twitch\.tv USERSTATE #(\S+)$/);
  if (!match) return null;
  const badges = parseBadgesTag(tagged.tags.get("badges") ?? "");
  return {
    channel: match[1],
    roomId: tagged.tags.get("room-id") || null,
    displayName: tagged.tags.get("display-name") || "",
    color: tagged.tags.get("color") || null,
    badges,
    isBroadcaster: badges.some((badge) => badge.set === "broadcaster"),
    isModerator: tagged.tags.get("mod") === "1",
    isSubscriber: tagged.tags.get("subscriber") === "1",
    isVip: badges.some((badge) => badge.set === "vip"),
  };
}
function parseUserNotice(tagged: IrcTaggedLine): TwitchSystemMessage | null {
  const match = tagged.rest.match(/^:\S+ USERNOTICE #(\S+)(?: :(.*))?$/s);
  if (!match) return null;
  const channel = match[1];
  const roomId = tagged.tags.get("room-id") || null;
  const trailingText = match[2] ?? "";
  const systemText = decodeTagValue(tagged.tags.get("system-msg") ?? "");
  const msgId = tagged.tags.get("msg-id") ?? "";
  const event = getUserNoticeEvent(msgId);
  const headline = systemText || getUserNoticeHeadline(msgId);
  const details = trailingText.trim() || null;
  const detailsEmotes =
    details && (tagged.tags.get("emotes") ?? "").trim()
      ? parseEmotesTag(tagged.tags.get("emotes") ?? "", details)
      : [];
  const announcementTheme = tagged.tags.get("msg-param-color") ?? null;
  const text =
    [headline, details].filter(Boolean).join(" ").trim() || "Channel event";
  return {
    id:
      tagged.tags.get("id") ||
      stableSystemMessageId(channel, msgId || "usernotice", text),
    channel,
    roomId,
    text,
    headline,
    details,
    detailsEmotes,
    receivedAt: parseTmiTimestamp(tagged.tags),
    event,
    level: event === "subscription" || event === "raid" ? "success" : "info",
    accentColor:
      event === "announcement"
        ? resolveAnnouncementColor(announcementTheme)
        : null,
    msgId: msgId || null,
    banDurationSeconds: null,
    actor: parseNoticeActor(tagged.tags),
    target: null,
    badges: parseBadgesTag(tagged.tags.get("badges") ?? ""),
    modActionKind: null,
    viewerCount: parseOptionalInt(tagged.tags.get("msg-param-viewerCount")),
    cumulativeMonths: parseOptionalInt(
      tagged.tags.get("msg-param-cumulative-months") ??
        tagged.tags.get("msg-param-months"),
    ),
    streakMonths: parseOptionalInt(tagged.tags.get("msg-param-streak-months")),
    giftCount: parseOptionalInt(
      tagged.tags.get("msg-param-mass-gift-count") ??
        tagged.tags.get("msg-param-sender-count"),
    ),
    subPlan: tagged.tags.get("msg-param-sub-plan") || null,
    announcementTheme,
  };
}
function parseNotice(tagged: IrcTaggedLine): TwitchSystemMessage | null {
  const match = tagged.rest.match(/^:\S+ NOTICE #(\S+) :(.*)$/s);
  if (!match) return null;
  const channel = match[1];
  const text = match[2].trim();
  if (!text) return null;
  return {
    id: stableSystemMessageId(channel, "notice", text),
    channel,
    roomId: tagged.tags.get("room-id") || null,
    text,
    headline: text,
    details: null,
    receivedAt: parseTmiTimestamp(tagged.tags),
    event: "notice",
    level: "warning",
    accentColor: null,
    msgId: tagged.tags.get("msg-id") || null,
    banDurationSeconds: parseOptionalInt(tagged.tags.get("ban-duration")),
    actor: null,
    target: null,
    badges: [],
    modActionKind: null,
    viewerCount: null,
    cumulativeMonths: null,
    streakMonths: null,
    giftCount: null,
    subPlan: null,
    announcementTheme: null,
  };
}
function parseBadgesTag(raw: string): TwitchBadge[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((b) => {
      const [set, version] = b.split("/");
      return { set, version: version ?? "1" };
    })
    .filter((b) => b.set);
}
function parseEmotesTag(raw: string, text: string): TwitchEmote[] {
  if (!raw) return [];
  const emotes: TwitchEmote[] = [];
  const toUtf16 = codePointRangeResolver(text);
  for (const group of raw.split("/")) {
    const [id, positions] = group.split(":");
    if (!id || !positions) continue;
    const imageUrl = buildTwitchEmoteCdnUrl(id);
    for (const pos of positions.split(",")) {
      const [start, end] = pos.split("-");
      const parsedStart = parseInt(start, 10);
      const parsedEnd = parseInt(end, 10);
      if (!Number.isFinite(parsedStart) || !Number.isFinite(parsedEnd)) {
        continue;
      }
      const range = toUtf16(parsedStart, parsedEnd);
      if (!range) {
        continue;
      }
      const code = text.slice(range.start, range.end + 1);
      emotes.push({
        id,
        code,
        provider: "twitch",
        imageUrl,
        start: range.start,
        end: range.end,
      });
    }
  }
  return emotes.sort((a, b) => a.start - b.start);
}
function parseMessageReceivedAt(tags: Map<string, string>): string {
  return (
    epochMsToIso(tags.get("rm-received-ts")) ??
    epochMsToIso(tags.get("tmi-sent-ts")) ??
    new Date().toISOString()
  );
}
function parseTmiTimestamp(tags: Map<string, string>): string {
  return epochMsToIso(tags.get("tmi-sent-ts")) ?? new Date().toISOString();
}
/** Null for a missing or bad value; `toISOString()` throws on an invalid date. */
function epochMsToIso(value: string | undefined): string | null {
  if (!value) return null;
  const date = new Date(Number(value));
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}
function decodeTagValue(value: string): string {
  if (value.indexOf("\\") === -1) return value;
  return value.replace(/\\(.?)/g, (_, escaped: string) => {
    switch (escaped) {
      case "s":
        return " ";
      case ":":
        return ";";
      case "r":
        return "\r";
      case "n":
        return "\n";
      default:
        return escaped;
    }
  });
}
function getUserNoticeEvent(msgId: string): TwitchSystemMessage["event"] {
  if (msgId === "announcement") {
    return "announcement";
  }
  if (msgId === "raid") {
    return "raid";
  }
  return isSubscriptionNotice(msgId) ? "subscription" : "status";
}
function getUserNoticeHeadline(msgId: string): string {
  switch (msgId) {
    case "announcement":
      return "Announcement";
    case "raid":
      return "Raid";
    case "ritual":
      return "Channel event";
    default:
      return "Channel event";
  }
}
function parseReplyTag(tags: Map<string, string>): TwitchChatReply | null {
  const parentMessageId = tags.get("reply-parent-msg-id");
  if (!parentMessageId) {
    return null;
  }
  const parentUserName =
    tags.get("reply-parent-user-login") ?? tags.get("reply-parent-login") ?? "";
  const threadRootMessageId =
    tags.get("reply-thread-parent-msg-id") || parentMessageId;
  return {
    parentMessageId,
    threadRootMessageId,
    parentDisplayName:
      tags.get("reply-parent-display-name") || parentUserName || "User",
    parentUserName,
    parentBody: decodeTagValue(tags.get("reply-parent-msg-body") ?? ""),
    parentColor: tags.get("reply-parent-user-color") || null,
  };
}
function parseNoticeActor(tags: Map<string, string>): TwitchNoticeActor | null {
  const userName = tags.get("login") ?? "";
  const displayName = tags.get("display-name") || userName;
  if (!displayName) {
    return null;
  }
  return {
    userId: tags.get("user-id") || null,
    userName,
    displayName,
    color: tags.get("color") || null,
  };
}
function parseOptionalInt(value: string | undefined): number | null {
  if (!value) {
    return null;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : null;
}
function resolveAnnouncementColor(value: string | null): string | null {
  switch (value?.toLowerCase()) {
    case "blue":
      return "#00d6d6";
    case "green":
      return "#00db84";
    case "orange":
      return "#ffb31a";
    case "purple":
      return "#ff75e6";
    case "primary":
      return "#9146ff";
    default:
      return "#9146ff";
  }
}
function isSubscriptionNotice(msgId: string): boolean {
  return /sub|gift|primepaidupgrade|anongiftpaidupgrade/i.test(msgId);
}
function stableMessageId(
  channel: string,
  userName: string,
  text: string,
): string {
  return `${channel}:${userName}:${Date.now()}:${text.slice(0, 20)}`;
}
function stableSystemMessageId(
  channel: string,
  eventType: string,
  text: string,
): string {
  return `${channel}:system:${eventType}:${Date.now()}:${text.slice(0, 24)}`;
}
function summarizeChatEvent(event: TwitchChatEvent): Record<string, unknown> {
  switch (event.type) {
    case "message":
      return {
        type: event.type,
        channel: event.message.channel,
        id: event.message.id,
        user: event.message.displayName,
        text: event.message.text.slice(0, 120),
        roomId: event.message.roomId,
      };
    case "system":
      return {
        type: event.type,
        channel: event.message.channel,
        event: event.message.event,
        msgId: event.message.msgId,
        text: event.message.text.slice(0, 120),
        roomId: event.message.roomId,
      };
    case "room-state":
      return {
        type: event.type,
        channel: event.state.channel,
        roomId: event.state.roomId,
        isComplete: event.state.isComplete,
        modes: event.state.modes,
      };
    case "self-state":
      return {
        type: event.type,
        channel: event.state.channel,
        roomId: event.state.roomId,
        displayName: event.state.displayName,
      };
    case "clear-msg":
      return {
        type: event.type,
        channel: event.event.channel,
        messageId: event.event.messageId,
        login: event.event.login,
      };
    case "clear-chat":
      return {
        type: event.type,
        channel: event.event.channel,
        targetUserName: event.event.targetUserName,
        targetUserId: event.event.targetUserId,
        banDurationSeconds: event.event.banDurationSeconds,
      };
    case "channel-joined":
    case "channel-parted":
      return { type: event.type, channel: event.channel };
    case "connection-lost":
      return { type: event.type, reason: event.reason };
    case "disconnected":
      return { type: event.type, reason: event.reason };
    case "connected":
    case "verified":
      return { type: event.type };
    case "log":
    case "error":
      return { type: event.type, text: event.text };
    default:
      return { type: (event as TwitchChatEvent).type };
  }
}
