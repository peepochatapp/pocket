import { getJson, HttpError, sendRequest, type HttpResponse } from '@/lib/net/http'

export type TwitchValidatedToken = {
  clientId: string
  login: string
  userId: string
  expiresIn: number
  scopes: string[]
}

export type TwitchUser = {
  id: string
  login: string
  displayName: string
  profileImageUrl: string
  bannerImageUrl: string
  description: string
  createdAt: string
  broadcasterType: string
  type: string
}

export class TwitchApiError extends Error {
  status: number
  /** From Ratelimit-Reset on a 429, when Twitch sent it. */
  retryAfterMs: number | null

  constructor(message: string, status: number, retryAfterMs: number | null = null) {
    super(message)
    this.name = 'TwitchApiError'
    this.status = status
    this.retryAfterMs = retryAfterMs
  }
}

function helixHeaders(accessToken: string, clientId: string): HeadersInit {
  return {
    Authorization: `Bearer ${accessToken}`,
    'Client-Id': clientId,
  }
}

type TwitchUserPayload = {
  id: string
  login: string
  display_name: string
  profile_image_url: string
  offline_image_url: string
  description: string
  created_at: string
  broadcaster_type: string
  type: string
}

function parseTwitchUser(user: TwitchUserPayload): TwitchUser {
  return {
    id: user.id,
    login: user.login,
    displayName: user.display_name,
    profileImageUrl: user.profile_image_url,
    bannerImageUrl: user.offline_image_url,
    description: user.description,
    createdAt: user.created_at,
    broadcasterType: user.broadcaster_type,
    type: user.type,
  }
}

export async function validateTwitchToken(
  accessToken: string
): Promise<TwitchValidatedToken> {
  const response = await fetch('https://id.twitch.tv/oauth2/validate', {
    headers: {
      Authorization: `OAuth ${accessToken}`,
    },
  })

  if (!response.ok) {
    throw new TwitchApiError(
      'Twitch token is invalid or expired.',
      response.status
    )
  }

  const payload = (await response.json()) as {
    client_id: string
    login: string
    user_id: string
    expires_in: number
    scopes?: string[]
  }

  return {
    clientId: payload.client_id,
    login: payload.login,
    userId: payload.user_id,
    expiresIn: payload.expires_in,
    scopes: payload.scopes ?? [],
  }
}

export async function fetchTwitchUser(
  accessToken: string,
  clientId: string
): Promise<TwitchUser> {
  const response = await fetch('https://api.twitch.tv/helix/users', {
    headers: helixHeaders(accessToken, clientId),
  })

  if (!response.ok) {
    throw new TwitchApiError(
      'Could not load Twitch user profile.',
      response.status
    )
  }

  const payload = (await response.json()) as {
    data?: TwitchUserPayload[]
  }

  const user = payload.data?.[0]
  if (!user) {
    throw new TwitchApiError('Twitch user profile was empty.', 404)
  }

  return parseTwitchUser(user)
}

export async function fetchTwitchUsersByLogin(
  logins: string[],
  accessToken: string,
  clientId: string
): Promise<TwitchUser[]> {
  const normalized = [
    ...new Set(
      logins.flatMap((login) => {
        const value = login.trim().replace(/^#/, '').toLowerCase()
        return value ? [value] : []
      })
    ),
  ]

  if (normalized.length === 0) {
    return []
  }

  const params = new URLSearchParams()
  for (const login of normalized) {
    params.append('login', login)
  }

  const response = await fetch(
    `https://api.twitch.tv/helix/users?${params.toString()}`,
    {
      headers: helixHeaders(accessToken, clientId),
    }
  )

  if (!response.ok) {
    throw new TwitchApiError('Could not load Twitch channels.', response.status)
  }

  const payload = (await response.json()) as { data?: TwitchUserPayload[] }
  return (payload.data ?? []).map(parseTwitchUser)
}

export function buildTwitchEmoteCdnUrl(
  emoteId: string,
  format: 'default' | 'static' | 'animated' = 'default',
  themeMode: 'light' | 'dark' = 'dark',
  scale = '2.0'
): string {
  return `https://static-cdn.jtvnw.net/emoticons/v2/${encodeURIComponent(emoteId)}/${format}/${themeMode}/${scale}`
}

async function helixGet<T>(
  path: string,
  accessToken: string,
  clientId: string,
  errorMessage: string
): Promise<T> {
  // XHR-based so live polling still completes while Pocket is in the background.
  try {
    return await getJson<T>(`https://api.twitch.tv/helix/${path}`, {
      Authorization: `Bearer ${accessToken}`,
      'Client-Id': clientId,
    })
  } catch (error) {
    throw new TwitchApiError(errorMessage, error instanceof HttpError ? error.status : 0)
  }
}

export type TwitchBadgeImage = {
  title: string
  url: string
}

/** Keyed by `${setId}/${version}`. */
export type TwitchBadgeMap = Map<string, TwitchBadgeImage>

type BadgeSetsPayload = {
  data?: {
    set_id: string
    versions?: { id: string; title: string; image_url_2x: string }[]
  }[]
}

function toBadgeMap(payload: BadgeSetsPayload): TwitchBadgeMap {
  const map: TwitchBadgeMap = new Map()
  for (const set of payload.data ?? []) {
    for (const version of set.versions ?? []) {
      map.set(`${set.set_id}/${version.id}`, {
        title: version.title,
        url: version.image_url_2x,
      })
    }
  }
  return map
}

export async function fetchGlobalBadges(accessToken: string, clientId: string) {
  return toBadgeMap(
    await helixGet<BadgeSetsPayload>(
      'chat/badges/global',
      accessToken,
      clientId,
      'Could not load global chat badges.'
    )
  )
}

export async function fetchChannelBadges(
  broadcasterId: string,
  accessToken: string,
  clientId: string
) {
  return toBadgeMap(
    await helixGet<BadgeSetsPayload>(
      `chat/badges?broadcaster_id=${encodeURIComponent(broadcasterId)}`,
      accessToken,
      clientId,
      'Could not load channel chat badges.'
    )
  )
}

export type TwitchLiveStream = {
  login: string
  viewerCount: number
  startedAt: string
  title: string
  gameName: string
}

/** Returns live streams for up to 100 logins. Offline channels are omitted. */
export async function fetchLiveStreams(
  logins: string[],
  accessToken: string,
  clientId: string
): Promise<TwitchLiveStream[]> {
  if (logins.length === 0) return []
  const params = new URLSearchParams({ first: '100' })
  for (const login of logins.slice(0, 100)) {
    params.append('user_login', login)
  }
  const payload = await helixGet<{
    data?: {
      user_login: string
      viewer_count: number
      started_at: string
      title: string
      game_name: string
    }[]
  }>(`streams?${params.toString()}`, accessToken, clientId, 'Could not load live status.')

  return (payload.data ?? []).map((stream) => ({
    login: stream.user_login.toLowerCase(),
    viewerCount: stream.viewer_count,
    startedAt: stream.started_at,
    title: stream.title,
    gameName: stream.game_name,
  }))
}

export type TwitchFollowedChannel = {
  id: string
  login: string
  displayName: string
}

/** Every channel the user follows (needs `user:read:follows`). */
export async function fetchFollowedChannels(
  userId: string,
  accessToken: string,
  clientId: string
): Promise<TwitchFollowedChannel[]> {
  const channels: TwitchFollowedChannel[] = []
  let cursor: string | undefined
  for (let page = 0; page < 20; page += 1) {
    const params = new URLSearchParams({ user_id: userId, first: '100' })
    if (cursor) params.set('after', cursor)
    const payload = await helixGet<{
      data?: { broadcaster_id: string; broadcaster_login: string; broadcaster_name: string }[]
      pagination?: { cursor?: string }
    }>(`channels/followed?${params.toString()}`, accessToken, clientId, 'Could not load followed channels.')
    for (const channel of payload.data ?? []) {
      channels.push({
        id: channel.broadcaster_id,
        login: channel.broadcaster_login,
        displayName: channel.broadcaster_name,
      })
    }
    cursor = payload.pagination?.cursor
    if (!cursor) break
  }
  return channels
}

/** Live streams among the channels the user follows (needs `user:read:follows`). */
export async function fetchFollowedStreams(
  userId: string,
  accessToken: string,
  clientId: string
): Promise<TwitchLiveStream[]> {
  const streams: TwitchLiveStream[] = []
  let cursor: string | undefined
  for (let page = 0; page < 10; page += 1) {
    const params = new URLSearchParams({ user_id: userId, first: '100' })
    if (cursor) params.set('after', cursor)
    const payload = await helixGet<{
      data?: {
        user_login: string
        viewer_count: number
        started_at: string
        title: string
        game_name: string
      }[]
      pagination?: { cursor?: string }
    }>(`streams/followed?${params.toString()}`, accessToken, clientId, 'Could not load live channels.')
    for (const stream of payload.data ?? []) {
      streams.push({
        login: stream.user_login.toLowerCase(),
        viewerCount: stream.viewer_count,
        startedAt: stream.started_at,
        title: stream.title,
        gameName: stream.game_name,
      })
    }
    cursor = payload.pagination?.cursor
    if (!cursor) break
  }
  return streams
}

export type TwitchUserEmote = {
  id: string
  name: string
  emoteType: string
  ownerId: string
  animated: boolean
}

/**
 * A channel's follower emotes, if the user can use them there: they follow
 * the channel, or it's their own. Follower emotes only work in their own
 * channel, so Get User Emotes leaves them out unless the user is also
 * subscribed (then they come with the sub emotes).
 */
export async function fetchChannelFollowerEmotes(
  broadcasterId: string,
  userId: string,
  accessToken: string,
  clientId: string
): Promise<TwitchUserEmote[]> {
  const payload = await helixGet<{
    data?: { id: string; name: string; emote_type: string; format: string[] }[]
  }>(
    `chat/emotes?broadcaster_id=${encodeURIComponent(broadcasterId)}`,
    accessToken,
    clientId,
    'Could not load channel emotes.'
  )
  const followerEmotes = (payload.data ?? []).filter((emote) => emote.emote_type === 'follower')
  if (followerEmotes.length === 0) return []

  if (broadcasterId !== userId) {
    const params = new URLSearchParams({ user_id: userId, broadcaster_id: broadcasterId })
    const follows = await helixGet<{ data?: unknown[] }>(
      `channels/followed?${params.toString()}`,
      accessToken,
      clientId,
      'Could not check whether you follow this channel.'
    )
    if ((follows.data ?? []).length === 0) return []
  }

  return followerEmotes.map((emote) => ({
    id: emote.id,
    name: emote.name,
    emoteType: 'follower',
    ownerId: broadcasterId,
    animated: emote.format.includes('animated'),
  }))
}

/** All emotes the signed-in user can use (needs `user:read:emotes`). */
export async function fetchUserEmotes(
  userId: string,
  accessToken: string,
  clientId: string,
  /** Called after each page with everything loaded so far. */
  onPage?: (soFar: TwitchUserEmote[]) => void
): Promise<TwitchUserEmote[]> {
  const emotes: TwitchUserEmote[] = []
  let cursor: string | undefined
  // Large accounts can have thousands of emotes; cap the pages we walk.
  for (let page = 0; page < 20; page += 1) {
    const params = new URLSearchParams({ user_id: userId })
    if (cursor) params.set('after', cursor)
    const payload = await helixGet<{
      data?: { id: string; name: string; emote_type: string; owner_id: string; format: string[] }[]
      pagination?: { cursor?: string }
    }>(
      `chat/emotes/user?${params.toString()}`,
      accessToken,
      clientId,
      'Could not load your Twitch emotes.'
    )
    for (const emote of payload.data ?? []) {
      emotes.push({
        id: emote.id,
        name: emote.name,
        emoteType: emote.emote_type,
        ownerId: emote.owner_id,
        animated: emote.format.includes('animated'),
      })
    }
    onPage?.([...emotes])
    cursor = payload.pagination?.cursor
    if (!cursor) break
  }
  return emotes
}

/** Twitch puts a readable reason in `message`; prefer it over our fallback. */
function retryAfterMs(response: Response): number | null {
  return retryAfterFromReset(response.status, response.headers.get('Ratelimit-Reset'))
}

function retryAfterFromReset(status: number, resetHeader: string | null): number | null {
  if (status !== 429 || !resetHeader) return null
  // Ratelimit-Reset is a Unix time in seconds.
  const reset = Number(resetHeader)
  if (!Number.isFinite(reset) || reset <= 0) return null
  return Math.max(0, reset * 1000 - Date.now())
}

async function throwHelixError(response: Response, fallback: string): Promise<never> {
  let message = fallback
  try {
    const payload = (await response.json()) as { message?: string }
    if (payload.message?.trim()) message = payload.message.trim()
  } catch {
    // Keep the fallback when the body isn't JSON.
  }
  throw new TwitchApiError(message, response.status, retryAfterMs(response))
}

export async function fetchTwitchUsersById(
  ids: string[],
  accessToken: string,
  clientId: string
): Promise<TwitchUser[]> {
  const unique = [...new Set(ids.map((id) => id.trim()).filter(Boolean))]
  if (unique.length === 0) return []
  const params = new URLSearchParams()
  for (const id of unique) params.append('id', id)
  const payload = await helixGet<{ data?: TwitchUserPayload[] }>(
    `users?${params.toString()}`,
    accessToken,
    clientId,
    'Could not load Twitch user.'
  )
  return (payload.data ?? []).map(parseTwitchUser)
}

export type TwitchSharedChatSession = {
  sessionId: string
  hostBroadcasterId: string
  participantIds: string[]
}

/** The channel's shared chat session, or null when it isn't sharing chat. */
export async function fetchSharedChatSession(
  broadcasterId: string,
  accessToken: string,
  clientId: string
): Promise<TwitchSharedChatSession | null> {
  const payload = await helixGet<{
    data?: { session_id?: string; host_broadcaster_id?: string; participants?: { broadcaster_id?: string }[] }[]
  }>(
    `shared_chat/session?broadcaster_id=${encodeURIComponent(broadcasterId)}`,
    accessToken,
    clientId,
    'Could not load shared chat session.'
  )
  const session = payload.data?.[0]
  const sessionId = session?.session_id?.trim()
  if (!session || !sessionId) return null
  return {
    sessionId,
    hostBroadcasterId: session.host_broadcaster_id?.trim() ?? '',
    participantIds: (session.participants ?? []).flatMap((participant) => {
      const id = participant.broadcaster_id?.trim()
      return id ? [id] : []
    }),
  }
}

type ModerationAuth = {
  broadcasterId: string
  userId: string
  accessToken: string
  clientId: string
}

/** Bans a user, or times them out when `durationSeconds` is set. */
export async function banTwitchUser({
  broadcasterId,
  moderatorId,
  userId,
  accessToken,
  clientId,
  durationSeconds,
  reason,
}: ModerationAuth & { moderatorId: string; durationSeconds?: number; reason?: string }) {
  const params = new URLSearchParams({ broadcaster_id: broadcasterId, moderator_id: moderatorId })
  const data: { user_id: string; duration?: number; reason?: string } = { user_id: userId }
  if (durationSeconds && durationSeconds > 0) data.duration = Math.floor(durationSeconds)
  if (reason?.trim()) data.reason = reason.trim()

  const response = await fetch(`https://api.twitch.tv/helix/moderation/bans?${params.toString()}`, {
    method: 'POST',
    headers: { ...helixHeaders(accessToken, clientId), 'Content-Type': 'application/json' },
    body: JSON.stringify({ data }),
  })
  if (!response.ok) {
    await throwHelixError(response, durationSeconds ? 'Could not time out user.' : 'Could not ban user.')
  }
}

/** Lifts a ban or timeout. */
export async function unbanTwitchUser({
  broadcasterId,
  moderatorId,
  userId,
  accessToken,
  clientId,
}: ModerationAuth & { moderatorId: string }) {
  const params = new URLSearchParams({
    broadcaster_id: broadcasterId,
    moderator_id: moderatorId,
    user_id: userId,
  })
  const response = await fetch(`https://api.twitch.tv/helix/moderation/bans?${params.toString()}`, {
    method: 'DELETE',
    headers: helixHeaders(accessToken, clientId),
  })
  if (!response.ok) {
    await throwHelixError(response, 'Could not pardon user.')
  }
}

export async function setTwitchModerator({
  broadcasterId,
  userId,
  accessToken,
  clientId,
  moderator,
}: ModerationAuth & { moderator: boolean }) {
  const params = new URLSearchParams({ broadcaster_id: broadcasterId, user_id: userId })
  const response = await fetch(`https://api.twitch.tv/helix/moderation/moderators?${params.toString()}`, {
    method: moderator ? 'POST' : 'DELETE',
    headers: helixHeaders(accessToken, clientId),
  })
  if (!response.ok) {
    await throwHelixError(response, moderator ? 'Could not add moderator.' : 'Could not remove moderator.')
  }
}

export async function setTwitchVip({
  broadcasterId,
  userId,
  accessToken,
  clientId,
  vip,
}: ModerationAuth & { vip: boolean }) {
  const params = new URLSearchParams({ broadcaster_id: broadcasterId, user_id: userId })
  const response = await fetch(`https://api.twitch.tv/helix/channels/vips?${params.toString()}`, {
    method: vip ? 'POST' : 'DELETE',
    headers: helixHeaders(accessToken, clientId),
  })
  if (!response.ok) {
    await throwHelixError(response, vip ? 'Could not add VIP.' : 'Could not remove VIP.')
  }
}

// ---------- chat commands ----------

export type HelixAuth = { accessToken: string; clientId: string }

/** POST/PUT/PATCH/DELETE against Helix; throws Twitch's own message when it gives one. */
async function helixSend<T = void>(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  params: Record<string, string>,
  { accessToken, clientId }: HelixAuth,
  fallback: string,
  body?: unknown
): Promise<T | null> {
  const query = new URLSearchParams(params).toString()
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    'Client-Id': clientId,
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  // XHR, not fetch: EventSub subscribes through here while Pocket is in the background.
  let response: HttpResponse
  try {
    response = await sendRequest(
      method,
      `https://api.twitch.tv/helix/${path}${query ? `?${query}` : ''}`,
      headers,
      body === undefined ? undefined : JSON.stringify(body)
    )
  } catch {
    throw new TwitchApiError(fallback, 0)
  }
  if (response.status < 200 || response.status >= 300) {
    let message = fallback
    try {
      const payload = JSON.parse(response.text) as { message?: string }
      if (payload.message?.trim()) message = payload.message.trim()
    } catch {
      // Keep the fallback when the body isn't JSON.
    }
    throw new TwitchApiError(message, response.status, retryAfterFromReset(response.status, response.header('Ratelimit-Reset')))
  }
  if (response.status === 204 || !response.text) return null
  try {
    return JSON.parse(response.text) as T
  } catch {
    return null
  }
}

export type ChatSettingsPatch = {
  emoteMode?: boolean
  subscriberMode?: boolean
  uniqueChatMode?: boolean
  followerMode?: boolean
  followerModeDuration?: number
  slowMode?: boolean
  slowModeWaitTime?: number
}

export async function updateTwitchChatSettings({
  broadcasterId,
  moderatorId,
  settings,
  ...auth
}: HelixAuth & { broadcasterId: string; moderatorId: string; settings: ChatSettingsPatch }) {
  const body: Record<string, boolean | number> = {}
  if (settings.emoteMode !== undefined) body.emote_mode = settings.emoteMode
  if (settings.subscriberMode !== undefined) body.subscriber_mode = settings.subscriberMode
  if (settings.uniqueChatMode !== undefined) body.unique_chat_mode = settings.uniqueChatMode
  if (settings.followerMode !== undefined) body.follower_mode = settings.followerMode
  if (settings.followerModeDuration !== undefined) body.follower_mode_duration = settings.followerModeDuration
  if (settings.slowMode !== undefined) body.slow_mode = settings.slowMode
  if (settings.slowModeWaitTime !== undefined) body.slow_mode_wait_time = settings.slowModeWaitTime
  await helixSend(
    'PATCH',
    'chat/settings',
    { broadcaster_id: broadcasterId, moderator_id: moderatorId },
    auth,
    'Could not update chat settings.',
    body
  )
}

/** Deletes one chat message. Twitch refuses messages from the broadcaster, other moderators, or over 6 hours old. */
export async function deleteTwitchChatMessage({
  broadcasterId,
  moderatorId,
  messageId,
  ...auth
}: HelixAuth & { broadcasterId: string; moderatorId: string; messageId: string }) {
  await helixSend(
    'DELETE',
    'moderation/chat',
    { broadcaster_id: broadcasterId, moderator_id: moderatorId, message_id: messageId },
    auth,
    'Could not delete the message.'
  )
}

export async function sendTwitchAnnouncement({
  broadcasterId,
  moderatorId,
  message,
  color,
  ...auth
}: HelixAuth & { broadcasterId: string; moderatorId: string; message: string; color?: string }) {
  await helixSend(
    'POST',
    'chat/announcements',
    { broadcaster_id: broadcasterId, moderator_id: moderatorId },
    auth,
    'Could not send announcement.',
    color ? { message, color } : { message }
  )
}

export async function clearTwitchChat({
  broadcasterId,
  moderatorId,
  ...auth
}: HelixAuth & { broadcasterId: string; moderatorId: string }) {
  await helixSend(
    'DELETE',
    'moderation/chat',
    { broadcaster_id: broadcasterId, moderator_id: moderatorId },
    auth,
    'Could not clear chat.'
  )
}

export async function sendTwitchShoutout({
  fromBroadcasterId,
  toBroadcasterId,
  moderatorId,
  ...auth
}: HelixAuth & { fromBroadcasterId: string; toBroadcasterId: string; moderatorId: string }) {
  await helixSend(
    'POST',
    'chat/shoutouts',
    { from_broadcaster_id: fromBroadcasterId, to_broadcaster_id: toBroadcasterId, moderator_id: moderatorId },
    auth,
    'Could not send shoutout.'
  )
}

export async function startTwitchCommercial({
  broadcasterId,
  length,
  ...auth
}: HelixAuth & { broadcasterId: string; length: number }) {
  const payload = await helixSend<{ data?: { length: number; retry_after: number }[] }>(
    'POST',
    'channels/commercial',
    {},
    auth,
    'Could not start commercial.',
    { broadcaster_id: broadcasterId, length }
  )
  const entry = payload?.data?.[0]
  return { length: entry?.length ?? length, retryAfter: entry?.retry_after ?? 0 }
}

export async function createTwitchStreamMarker({
  userId,
  description,
  ...auth
}: HelixAuth & { userId: string; description?: string }) {
  const trimmed = description?.trim().slice(0, 140)
  const payload = await helixSend<{ data?: { position_seconds: number }[] }>(
    'POST',
    'streams/markers',
    {},
    auth,
    'Could not create stream marker.',
    trimmed ? { user_id: userId, description: trimmed } : { user_id: userId }
  )
  return { positionSeconds: payload?.data?.[0]?.position_seconds ?? 0 }
}

export async function startTwitchRaid({
  fromBroadcasterId,
  toBroadcasterId,
  ...auth
}: HelixAuth & { fromBroadcasterId: string; toBroadcasterId: string }) {
  await helixSend(
    'POST',
    'raids',
    { from_broadcaster_id: fromBroadcasterId, to_broadcaster_id: toBroadcasterId },
    auth,
    'Could not start raid.'
  )
}

export async function cancelTwitchRaid({ broadcasterId, ...auth }: HelixAuth & { broadcasterId: string }) {
  await helixSend('DELETE', 'raids', { broadcaster_id: broadcasterId }, auth, 'Could not cancel raid.')
}

export type TwitchBlockedUser = { userId: string; userLogin: string }

/** Everyone the user has blocked (needs `user:read:blocked_users`). */
export async function fetchTwitchBlockedUsers({
  userId,
  accessToken,
  clientId,
}: HelixAuth & { userId: string }): Promise<TwitchBlockedUser[]> {
  const users: TwitchBlockedUser[] = []
  let cursor: string | undefined
  for (let page = 0; page < 50; page += 1) {
    const params = new URLSearchParams({ broadcaster_id: userId, first: '100' })
    if (cursor) params.set('after', cursor)
    const payload = await helixGet<{
      data?: { user_id: string; user_login: string }[]
      pagination?: { cursor?: string }
    }>(`users/blocks?${params.toString()}`, accessToken, clientId, 'Could not load blocked users.')
    for (const user of payload.data ?? []) users.push({ userId: user.user_id, userLogin: user.user_login })
    cursor = payload.pagination?.cursor
    if (!cursor) break
  }
  return users
}

export async function setTwitchUserBlocked({
  targetUserId,
  blocked,
  ...auth
}: HelixAuth & { targetUserId: string; blocked: boolean }) {
  await helixSend(
    blocked ? 'PUT' : 'DELETE',
    'users/blocks',
    { target_user_id: targetUserId },
    auth,
    blocked ? 'Could not block user.' : 'Could not unblock user.'
  )
}

// ---------- EventSub and AutoMod ----------

export type EventSubSubscriptionRequest = {
  type: string
  version: string
  condition: Record<string, string>
  transport: { method: 'websocket'; session_id: string }
}

export async function createTwitchEventSubSubscription({
  subscription,
  ...auth
}: HelixAuth & { subscription: EventSubSubscriptionRequest }): Promise<{ id: string; status: string }> {
  const payload = await helixSend<{ data?: { id: string; status: string }[] }>(
    'POST',
    'eventsub/subscriptions',
    {},
    auth,
    'Could not subscribe to channel events.',
    subscription
  )
  const created = payload?.data?.[0]
  return { id: created?.id ?? '', status: created?.status ?? 'enabled' }
}

export async function deleteTwitchEventSubSubscription({
  subscriptionId,
  ...auth
}: HelixAuth & { subscriptionId: string }) {
  await helixSend('DELETE', 'eventsub/subscriptions', { id: subscriptionId }, auth, 'Could not unsubscribe.')
}

/** Approves (ALLOW) or denies (DENY) a message AutoMod is holding. */
export async function manageHeldAutomodMessage({
  moderatorId,
  messageId,
  action,
  ...auth
}: HelixAuth & { moderatorId: string; messageId: string; action: 'ALLOW' | 'DENY' }) {
  await helixSend(
    'POST',
    'moderation/automod/message',
    {},
    auth,
    action === 'ALLOW' ? 'Could not approve the message.' : 'Could not deny the message.',
    { user_id: moderatorId, msg_id: messageId, action }
  )
}
