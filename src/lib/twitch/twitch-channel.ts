export function normalizeChannelLogin(channel: string): string {
  return channel.trim().replace(/^#/, '').toLowerCase()
}
