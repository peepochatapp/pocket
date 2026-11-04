import type { TwitchAccount } from '@/lib/peepochat/config'
import { fetchTwitchBlockedUsers, setTwitchUserBlocked } from '@/lib/twitch/twitch-api'

const READ_SCOPE = 'user:read:blocked_users'
const MANAGE_SCOPE = 'user:manage:blocked_users'

/** Shown in place of a blocked user's name, like Peepochat. */
export const BLOCKED_USER_NAME = 'Blocked User'

export function canReadBlockedUsers(account: TwitchAccount | null) {
  return Boolean(account?.scopes.includes(READ_SCOPE))
}

export function canManageBlockedUsers(account: TwitchAccount | null) {
  return Boolean(account?.scopes.includes(MANAGE_SCOPE))
}

export type BlockedUsersSnapshot = {
  ids: ReadonlySet<string>
  logins: ReadonlySet<string>
}

const EMPTY: BlockedUsersSnapshot = { ids: new Set(), logins: new Set() }

function normalizeLogin(login: string | null | undefined) {
  return login?.replace(/^@/, '').trim().toLowerCase() ?? ''
}

export function isBlockedIn(snapshot: BlockedUsersSnapshot, userId?: string | null, login?: string | null) {
  if (userId && snapshot.ids.has(userId)) return true
  if (snapshot.logins.size === 0) return false
  const normalized = normalizeLogin(login)
  return Boolean(normalized && snapshot.logins.has(normalized))
}

/**
 * The signed-in user's Twitch block list. Loaded once per account and kept up
 * to date when blocking or unblocking from Pocket. Blocks made elsewhere show
 * up on the next launch.
 */
class BlockedUsers {
  private snapshot = EMPTY
  private accountId: string | null = null
  /** The token the last load ran with; a new token retries a failed load. */
  private loadedWith: string | null = null
  private generation = 0
  private listeners = new Set<() => void>()

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = () => this.snapshot

  isBlocked(userId?: string | null, login?: string | null) {
    return isBlockedIn(this.snapshot, userId, login)
  }

  setAccount(account: TwitchAccount | null) {
    const id = account && canReadBlockedUsers(account) ? account.id : null
    if (id !== this.accountId) {
      this.accountId = id
      this.loadedWith = null
      this.generation += 1
      this.publish(EMPTY)
    }
    if (!account || !id || this.loadedWith === account.accessToken) return
    this.loadedWith = account.accessToken
    const generation = this.generation
    void fetchTwitchBlockedUsers({ userId: id, accessToken: account.accessToken, clientId: account.clientId })
      .then((users) => {
        if (generation !== this.generation) return
        this.publish({
          ids: new Set(users.map((user) => user.userId)),
          logins: new Set(users.map((user) => normalizeLogin(user.userLogin))),
        })
      })
      .catch(() => {
        // Try again the next time the token changes.
        if (generation === this.generation) this.loadedWith = null
      })
  }

  async setBlocked(account: TwitchAccount, user: { id: string; login: string }, blocked: boolean) {
    await setTwitchUserBlocked({
      targetUserId: user.id,
      blocked,
      accessToken: account.accessToken,
      clientId: account.clientId,
    })
    if (account.id !== this.accountId) return
    const ids = new Set(this.snapshot.ids)
    const logins = new Set(this.snapshot.logins)
    const login = normalizeLogin(user.login)
    if (blocked) {
      ids.add(user.id)
      if (login) logins.add(login)
    } else {
      ids.delete(user.id)
      logins.delete(login)
    }
    this.publish({ ids, logins })
  }

  private publish(snapshot: BlockedUsersSnapshot) {
    if (snapshot === this.snapshot) return
    this.snapshot = snapshot
    for (const listener of this.listeners) listener()
  }
}

export const blockedUsers = new BlockedUsers()
