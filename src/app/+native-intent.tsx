import { parseOpenChannelUrl, requestOpenChannel } from '@/lib/notifications/open-channel'
import { isTwitchOAuthCallbackUrl } from '@/lib/twitch/twitch-oauth'

// The sign-in screen reads Twitch callback links itself, so keep the router
// off them: stay put on a warm start, and open the app normally on a cold one.
// Notification taps work the same way, after asking the shell to open the channel.
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  try {
    if (isTwitchOAuthCallbackUrl(path) || /^\/?oauth(?:[/?#]|$)/.test(path)) {
      return initial ? '/' : null
    }
    const channel = parseOpenChannelUrl(path)
    if (channel) {
      requestOpenChannel(channel)
      return initial ? '/' : null
    }
  } catch {}
  return path
}
