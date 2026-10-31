import { Linking, Platform } from 'react-native'
import * as AuthSession from 'expo-auth-session'
import * as WebBrowser from 'expo-web-browser'

WebBrowser.maybeCompleteAuthSession()

export const TWITCH_OAUTH_SCOPES = [
  'user:read:emotes',
  'user:read:chat',
  'chat:read',
  'chat:edit',
  'user:read:follows',
  // User card moderation: ban/timeout/pardon, and mod/VIP for broadcasters.
  'moderator:manage:banned_users',
  'channel:manage:moderators',
  'channel:manage:vips',
] as const

export type TwitchOAuthResult = {
  accessToken: string
  refreshToken: string | null
  expiresIn: number | null
  scope: string[]
  tokenType: string
}

export type TwitchOAuthError = {
  error: string
  errorDescription: string | null
}

export type TwitchDeviceAuthorization = {
  deviceCode: string
  userCode: string
  verificationUri: string
  expiresIn: number
  interval: number
}

const discovery: AuthSession.DiscoveryDocument = {
  authorizationEndpoint: 'https://id.twitch.tv/oauth2/authorize',
}

type DeviceCodeStartResponse = {
  device_code: string
  expires_in: number
  interval: number
  user_code: string
  verification_uri: string
}

type DeviceCodeTokenSuccess = {
  access_token: string
  refresh_token?: string
  expires_in?: number
  scope?: string[] | string
  token_type?: string
}

type DeviceCodeTokenPending = {
  status?: number
  message?: string
}

export function getTwitchClientId(): string {
  return process.env.EXPO_PUBLIC_TWITCH_CLIENT_ID?.trim() ?? ''
}

export function isTwitchOAuthConfigured(): boolean {
  return getTwitchClientId().length > 0
}

export function getTwitchWebRedirectUri(): string {
  const fromEnv = process.env.EXPO_PUBLIC_TWITCH_REDIRECT_URI?.trim()
  if (fromEnv) {
    return fromEnv
  }

  return AuthSession.makeRedirectUri({
    path: 'oauth',
  })
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function normalizeScopes(scope: string[] | string | undefined): string[] {
  if (Array.isArray(scope)) {
    return scope.flatMap((entry) => {
      const trimmed = entry.trim()
      return trimmed ? [trimmed] : []
    })
  }

  if (typeof scope === 'string') {
    return scope.split(/[\s+]+/).flatMap((entry) => {
      const trimmed = entry.trim()
      return trimmed ? [trimmed] : []
    })
  }

  return []
}

export async function startTwitchDeviceAuthorization(): Promise<
  TwitchDeviceAuthorization | TwitchOAuthError
> {
  const clientId = getTwitchClientId()
  if (!clientId) {
    return {
      error: 'missing_client_id',
      errorDescription:
        'Set EXPO_PUBLIC_TWITCH_CLIENT_ID in your environment before signing in.',
    }
  }

  const body = new URLSearchParams({
    client_id: clientId,
    scopes: TWITCH_OAUTH_SCOPES.join(' '),
  })

  const response = await fetch('https://id.twitch.tv/oauth2/device', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  })

  if (!response.ok) {
    const text = await response.text()
    return {
      error: 'device_code_failed',
      errorDescription:
        text ||
        'Could not start Twitch device login. Confirm this Client ID supports Device Code Grant.',
    }
  }

  const payload = (await response.json()) as DeviceCodeStartResponse
  return {
    deviceCode: payload.device_code,
    userCode: payload.user_code,
    verificationUri: payload.verification_uri,
    expiresIn: payload.expires_in,
    interval: Math.max(payload.interval ?? 5, 1),
  }
}

export async function pollTwitchDeviceToken(
  authorization: TwitchDeviceAuthorization,
  options?: {
    signal?: AbortSignal
    onInterval?: (secondsRemaining: number) => void
  }
): Promise<TwitchOAuthResult | TwitchOAuthError> {
  const clientId = getTwitchClientId()
  const deadline = Date.now() + authorization.expiresIn * 1000
  let intervalMs = authorization.interval * 1000

  while (Date.now() < deadline) {
    if (options?.signal?.aborted) {
      return {
        error: 'cancelled',
        errorDescription: 'Twitch login was cancelled.',
      }
    }

    options?.onInterval?.(
      Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
    )

    const body = new URLSearchParams({
      client_id: clientId,
      device_code: authorization.deviceCode,
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      scopes: TWITCH_OAUTH_SCOPES.join(' '),
    })

    const response = await fetch('https://id.twitch.tv/oauth2/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    })

    const payload = (await response.json()) as
      | DeviceCodeTokenSuccess
      | DeviceCodeTokenPending

    if (response.ok && 'access_token' in payload && payload.access_token) {
      return {
        accessToken: payload.access_token,
        refreshToken: payload.refresh_token ?? null,
        expiresIn:
          typeof payload.expires_in === 'number' ? payload.expires_in : null,
        scope: normalizeScopes(payload.scope),
        tokenType: payload.token_type ?? 'bearer',
      }
    }

    const message =
      'message' in payload ? (payload.message ?? '').toLowerCase() : ''

    if (message.includes('authorization_pending')) {
      await sleep(intervalMs)
      continue
    }

    if (message.includes('slow_down')) {
      intervalMs += 1000
      await sleep(intervalMs)
      continue
    }

    if (message.includes('expired_token') || message.includes('expired')) {
      return {
        error: 'expired',
        errorDescription: 'The Twitch login code expired. Try again.',
      }
    }

    if (message.includes('access_denied')) {
      return {
        error: 'access_denied',
        errorDescription: 'Twitch login was denied.',
      }
    }

    return {
      error: 'token_poll_failed',
      errorDescription:
        ('message' in payload && payload.message) ||
        'Could not finish Twitch device login.',
    }
  }

  return {
    error: 'expired',
    errorDescription: 'The Twitch login code expired. Try again.',
  }
}

export async function openTwitchDeviceVerification(
  verificationUri: string
): Promise<void> {
  const canOpen = await Linking.canOpenURL(verificationUri)
  if (canOpen) {
    await Linking.openURL(verificationUri)
    return
  }

  await WebBrowser.openBrowserAsync(verificationUri)
}

async function promptTwitchImplicitLogin(): Promise<
  TwitchOAuthResult | TwitchOAuthError
> {
  const clientId = getTwitchClientId()
  const redirectUri = getTwitchWebRedirectUri()

  if (!redirectUri.startsWith('https://') && !redirectUri.startsWith('http://localhost')) {
    return {
      error: 'invalid_redirect',
      errorDescription:
        `Twitch requires an HTTPS redirect URI. Current value: "${redirectUri}". Set EXPO_PUBLIC_TWITCH_REDIRECT_URI.`,
    }
  }

  const request = new AuthSession.AuthRequest({
    clientId,
    redirectUri,
    scopes: [...TWITCH_OAUTH_SCOPES],
    responseType: AuthSession.ResponseType.Token,
    usePKCE: false,
    extraParams: {
      force_verify: 'true',
    },
  })

  const result = await request.promptAsync(discovery)

  if (result.type === 'cancel' || result.type === 'dismiss') {
    return {
      error: 'cancelled',
      errorDescription: 'Twitch login was cancelled.',
    }
  }

  if (result.type === 'error') {
    return {
      error: result.error?.code ?? 'oauth_error',
      errorDescription:
        result.error?.message ??
        result.params.error_description ??
        'Twitch login failed.',
    }
  }

  if (result.type !== 'success') {
    return {
      error: 'unexpected_response',
      errorDescription: 'Unexpected Twitch login response.',
    }
  }

  const accessToken =
    result.authentication?.accessToken ?? result.params.access_token
  if (!accessToken) {
    return {
      error: 'missing_token',
      errorDescription: 'Twitch did not return an access token.',
    }
  }

  const expiresRaw =
    result.authentication?.expiresIn?.toString() ?? result.params.expires_in
  const expiresIn = expiresRaw ? Number.parseInt(expiresRaw, 10) : null
  const authScope = result.authentication?.scope
  const scopeRaw = Array.isArray(authScope)
    ? authScope.join(' ')
    : typeof authScope === 'string'
      ? authScope
      : (result.params.scope ?? '')

  return {
    accessToken,
    refreshToken: null,
    expiresIn: Number.isFinite(expiresIn) ? expiresIn : null,
    scope: normalizeScopes(scopeRaw),
    tokenType:
      result.authentication?.tokenType ?? result.params.token_type ?? 'bearer',
  }
}

export async function promptTwitchLogin(options?: {
  signal?: AbortSignal
  onDeviceAuthorization?: (authorization: TwitchDeviceAuthorization) => void
}): Promise<TwitchOAuthResult | TwitchOAuthError> {
  if (!isTwitchOAuthConfigured()) {
    return {
      error: 'missing_client_id',
      errorDescription:
        'Set EXPO_PUBLIC_TWITCH_CLIENT_ID in your environment before signing in.',
    }
  }

  if (Platform.OS === 'web') {
    return promptTwitchImplicitLogin()
  }

  const authorization = await startTwitchDeviceAuthorization()
  if (isTwitchOAuthError(authorization)) {
    return authorization
  }

  options?.onDeviceAuthorization?.(authorization)
  await openTwitchDeviceVerification(authorization.verificationUri)
  return pollTwitchDeviceToken(authorization, { signal: options?.signal })
}

export function formatTwitchOAuthError(error: TwitchOAuthError): string {
  if (error.error === 'redirect_mismatch') {
    const registered = getTwitchWebRedirectUri()
    return (
      error.errorDescription ??
      `Redirect URI mismatch. Pocket is using "${registered}". Add that exact HTTPS URL in the Twitch Developer Console.`
    )
  }

  return error.errorDescription ?? error.error ?? 'Twitch login failed.'
}

export function isTwitchOAuthError(
  value: TwitchOAuthResult | TwitchOAuthError | TwitchDeviceAuthorization
): value is TwitchOAuthError {
  return 'error' in value
}

/**
 * Device Code Grant issues public-client tokens, so refreshing only needs the
 * client ID and refresh token. Returns null if Twitch rejects the refresh.
 */
export async function refreshTwitchToken(
  refreshToken: string
): Promise<TwitchOAuthResult | null> {
  const clientId = getTwitchClientId()
  if (!clientId || !refreshToken) return null

  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  })

  try {
    const response = await fetch('https://id.twitch.tv/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    })
    if (!response.ok) return null

    const payload = (await response.json()) as DeviceCodeTokenSuccess
    if (!payload.access_token) return null

    return {
      accessToken: payload.access_token,
      refreshToken: payload.refresh_token ?? refreshToken,
      expiresIn: typeof payload.expires_in === 'number' ? payload.expires_in : null,
      scope: normalizeScopes(payload.scope),
      tokenType: payload.token_type ?? 'bearer',
    }
  } catch {
    return null
  }
}
