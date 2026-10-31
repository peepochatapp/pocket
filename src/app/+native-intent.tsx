import { isTwitchOAuthCallbackUrl } from '@/lib/twitch/twitch-oauth'

// The sign-in screen reads Twitch callback links itself, so keep the router
// off them: stay put on a warm start, and open the app normally on a cold one.
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  try {
    if (isTwitchOAuthCallbackUrl(path) || /^\/?oauth(?:[/?#]|$)/.test(path)) {
      return initial ? '/' : null
    }
  } catch {}
  return path
}
