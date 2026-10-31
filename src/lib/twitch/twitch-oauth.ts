import * as Crypto from 'expo-crypto'
import * as WebBrowser from 'expo-web-browser'

import { getJsonItem, removeItem, setJsonItem } from '@/lib/peepochat/storage'

// Pocket signs in through Peepochat's Twitch app. Twitch only accepts https
// (or localhost) redirects, so Twitch sends the token to Peepochat, and
// Peepochat forwards any callback whose state starts with POCKET_STATE_PREFIX
// to TWITCH_OAUTH_CALLBACK_URL. The client ID, redirect, and scopes must
// match Peepochat's (src/lib/twitch/auth/oauth.ts in the web app).
export const TWITCH_CLIENT_ID = 'cegci0xp3k9pi8ex9hfzt10h9chbog'
// Twitch matches the redirect exactly, so drop any trailing slash to match
// Peepochat, which sends its origin.
const PEEPOCHAT_REDIRECT_URI = (
  process.env.EXPO_PUBLIC_PEEPOCHAT_URL?.trim() || 'https://chat.rcw.lol'
).replace(/\/+$/, '')
export const TWITCH_OAUTH_CALLBACK_URL = 'peepochat://oauth'
const POCKET_STATE_PREFIX = 'pocket-'

const PENDING_LOGIN_KEY = 'peepochat-pocket::pending-login'
const PENDING_LOGIN_TTL_MS = 15 * 60 * 1000

export const TWITCH_OAUTH_SCOPES = [
  'user:read:emotes',
  'user:read:chat',
  'chat:read',
  'chat:edit',
  'moderation:read',
  'moderator:manage:banned_users',
  'moderator:manage:automod',
  'moderator:read:blocked_terms',
  'moderator:read:unban_requests',
  'moderator:read:moderators',
  'moderator:read:vips',
  'moderator:read:suspicious_users',
  'moderator:read:warnings',
  'channel:manage:moderators',
  'moderator:manage:announcements',
  'moderator:manage:chat_settings',
  'moderator:manage:chat_messages',
  'moderator:manage:shoutouts',
  'channel:edit:commercial',
  'channel:manage:raids',
  'channel:manage:broadcast',
  'channel:manage:vips',
  'user:read:follows',
  'user:read:blocked_users',
  'user:manage:blocked_users',
] as const

export type TwitchOAuthResult = {
  accessToken: string
}

export type TwitchOAuthError = {
  error: string
  errorDescription: string | null
}

type PendingLogin = {
  state: string
  createdAt: number
}

/**
 * Opens Twitch's authorize page in a Custom Tab. The state is saved so the
 * login can still finish if Android kills Pocket while the browser is open.
 */
export async function openTwitchLogin(): Promise<void> {
  const state = `${POCKET_STATE_PREFIX}${Crypto.randomUUID()}`
  await setJsonItem(PENDING_LOGIN_KEY, {
    state,
    createdAt: Date.now(),
  } satisfies PendingLogin)

  const params = new URLSearchParams({
    client_id: TWITCH_CLIENT_ID,
    redirect_uri: PEEPOCHAT_REDIRECT_URI,
    response_type: 'token',
    scope: TWITCH_OAUTH_SCOPES.join(' '),
    state,
    force_verify: 'true',
  })

  // Same task as the app, so the callback link closes the tab on its way back.
  await WebBrowser.openBrowserAsync(
    `https://id.twitch.tv/oauth2/authorize?${params.toString()}`,
    { createTask: false }
  )
}

export function isTwitchOAuthCallbackUrl(url: string): boolean {
  return url.startsWith(TWITCH_OAUTH_CALLBACK_URL)
}

function decodeParam(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '))
  } catch {
    return value
  }
}

// React Native's URLSearchParams can't parse, so read the pairs by hand.
// Accepts both the query and the fragment, wherever Twitch put the values.
function parseCallbackParams(url: string): Map<string, string> {
  const params = new Map<string, string>()
  const start = url.search(/[?#]/)
  if (start === -1) return params

  for (const pair of url.slice(start + 1).split(/[&#?]/)) {
    if (!pair) continue
    const eq = pair.indexOf('=')
    const key = decodeParam(eq === -1 ? pair : pair.slice(0, eq))
    const value = decodeParam(eq === -1 ? '' : pair.slice(eq + 1))
    if (!params.has(key)) params.set(key, value)
  }
  return params
}

const handledUrls = new Set<string>()

/**
 * Reads a peepochat://oauth callback. Returns null when it isn't for a login
 * this device started, or was already handled.
 */
export async function consumeTwitchOAuthCallback(
  url: string
): Promise<TwitchOAuthResult | TwitchOAuthError | null> {
  if (!isTwitchOAuthCallbackUrl(url) || handledUrls.has(url)) return null
  handledUrls.add(url)

  const params = parseCallbackParams(url)
  const pending = await getJsonItem<PendingLogin>(PENDING_LOGIN_KEY)
  if (!pending || params.get('state') !== pending.state) return null
  await removeItem(PENDING_LOGIN_KEY)

  if (Date.now() - pending.createdAt > PENDING_LOGIN_TTL_MS) {
    return {
      error: 'expired',
      errorDescription: 'That sign-in took too long. Please try again.',
    }
  }

  const error = params.get('error')
  if (error) {
    return {
      // Twitch reports its Cancel button as access_denied.
      error: error === 'access_denied' ? 'cancelled' : error,
      errorDescription: params.get('error_description') || null,
    }
  }

  const accessToken = params.get('access_token')
  if (!accessToken) {
    return {
      error: 'missing_token',
      errorDescription: 'Twitch did not return an access token.',
    }
  }

  return { accessToken }
}

export function formatTwitchOAuthError(error: TwitchOAuthError): string {
  return error.errorDescription ?? error.error ?? 'Twitch login failed.'
}

export function isTwitchOAuthError(
  value: TwitchOAuthResult | TwitchOAuthError
): value is TwitchOAuthError {
  return 'error' in value
}
