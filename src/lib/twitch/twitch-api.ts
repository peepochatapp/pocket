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

  constructor(message: string, status: number) {
    super(message)
    this.name = 'TwitchApiError'
    this.status = status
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
  scale = '1.0'
): string {
  return `https://static-cdn.jtvnw.net/emoticons/v2/${encodeURIComponent(emoteId)}/${format}/${themeMode}/${scale}`
}
