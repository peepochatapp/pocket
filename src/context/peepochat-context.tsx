import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react'

import {
  createDefaultConfig,
  normalizeConfig,
  parseAppConfig,
  PEEPOCHAT_POCKET_STORAGE_KEY,
  type AppConfig,
  type TwitchAccount,
  type TwitchChannel,
} from '@/lib/peepochat/config'
import {
  getJsonItem,
  getSecureItem,
  setJsonItem,
  setSecureItem,
} from '@/lib/peepochat/storage'
import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'

const ACCESS_TOKEN_KEY = 'twitch_access_token'
const REFRESH_TOKEN_KEY = 'twitch_refresh_token'
const SAVE_DEBOUNCE_MS = 250

type PeepochatContextValue = {
  config: AppConfig
  isHydrating: boolean
  account: TwitchAccount | null
  channels: TwitchChannel[]
  activeChannelLogin: string
  setAccount: (account: TwitchAccount | null) => Promise<void>
  addChannel: (channel: TwitchChannel) => void
  updateChannel: (login: string, patch: Partial<TwitchChannel>) => void
  removeChannel: (login: string) => void
  setActiveChannel: (login: string) => void
  reorderChannels: (orderedLogins: string[]) => void
}

const PeepochatContext = createContext<PeepochatContextValue | null>(null)

function withTwitch(
  config: AppConfig,
  patch: Partial<AppConfig['twitch']>
): AppConfig {
  return normalizeConfig({ ...config, twitch: { ...config.twitch, ...patch } })
}

export function PeepochatProvider({ children }: PropsWithChildren) {
  const [config, setConfig] = useState<AppConfig>(createDefaultConfig)
  const [isHydrating, setIsHydrating] = useState(true)
  const hydrated = useRef(false)

  useEffect(() => {
    let cancelled = false

    void (async () => {
      const [stored, token, refreshToken] = await Promise.all([
        getJsonItem<unknown>(PEEPOCHAT_POCKET_STORAGE_KEY),
        getSecureItem(ACCESS_TOKEN_KEY),
        getSecureItem(REFRESH_TOKEN_KEY),
      ])
      if (cancelled) return

      const parsed = parseAppConfig(stored) ?? createDefaultConfig()
      parsed.twitch.account =
        parsed.twitch.account && token
          ? { ...parsed.twitch.account, accessToken: token, refreshToken }
          : null

      hydrated.current = true
      setConfig(normalizeConfig(parsed))
      setIsHydrating(false)
    })()

    return () => {
      cancelled = true
    }
  }, [])

  // Persist after changes settle. Tokens live in secure storage, not here.
  useEffect(() => {
    if (!hydrated.current) return
    const timer = setTimeout(() => {
      const account = config.twitch.account
      void setJsonItem(PEEPOCHAT_POCKET_STORAGE_KEY, {
        ...config,
        updatedAt: new Date().toISOString(),
        twitch: {
          ...config.twitch,
          account: account
            ? { ...account, accessToken: '', refreshToken: null }
            : null,
        },
      } satisfies AppConfig)
    }, SAVE_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [config])

  const setAccount = useCallback(async (account: TwitchAccount | null) => {
    await Promise.all([
      setSecureItem(ACCESS_TOKEN_KEY, account?.accessToken || null),
      setSecureItem(REFRESH_TOKEN_KEY, account?.accessToken ? account.refreshToken : null),
    ])
    setConfig((prev) => withTwitch(prev, { account }))
  }, [])

  const addChannel = useCallback((channel: TwitchChannel) => {
    const login = normalizeChannelLogin(channel.login)
    if (!login) return
    setConfig((prev) =>
      withTwitch(prev, {
        channels: [
          ...prev.twitch.channels.filter((existing) => existing.login !== login),
          { ...channel, login },
        ],
        activeChannelLogin: login,
      })
    )
  }, [])

  const updateChannel = useCallback(
    (login: string, patch: Partial<TwitchChannel>) => {
      const normalized = normalizeChannelLogin(login)
      setConfig((prev) =>
        withTwitch(prev, {
          channels: prev.twitch.channels.map((channel) =>
            channel.login === normalized ? { ...channel, ...patch, login: normalized } : channel
          ),
        })
      )
    },
    []
  )

  const removeChannel = useCallback((login: string) => {
    const normalized = normalizeChannelLogin(login)
    setConfig((prev) => {
      const index = prev.twitch.channels.findIndex((channel) => channel.login === normalized)
      const channels = prev.twitch.channels.filter((channel) => channel.login !== normalized)
      // Land on the neighbour above, like Discord does when leaving a server.
      const activeChannelLogin =
        prev.twitch.activeChannelLogin === normalized
          ? (channels[Math.max(0, index - 1)]?.login ?? '')
          : prev.twitch.activeChannelLogin
      return withTwitch(prev, { channels, activeChannelLogin })
    })
  }, [])

  const setActiveChannel = useCallback((login: string) => {
    const normalized = normalizeChannelLogin(login)
    if (!normalized) return
    setConfig((prev) =>
      prev.twitch.activeChannelLogin === normalized
        ? prev
        : withTwitch(prev, { activeChannelLogin: normalized })
    )
  }, [])

  const reorderChannels = useCallback((orderedLogins: string[]) => {
    setConfig((prev) => {
      const byLogin = new Map(prev.twitch.channels.map((channel) => [channel.login, channel]))
      const ordered: TwitchChannel[] = []
      for (const login of orderedLogins) {
        const channel = byLogin.get(normalizeChannelLogin(login))
        if (channel) {
          ordered.push(channel)
          byLogin.delete(channel.login)
        }
      }
      return withTwitch(prev, { channels: [...ordered, ...byLogin.values()] })
    })
  }, [])

  const value = useMemo<PeepochatContextValue>(
    () => ({
      config,
      isHydrating,
      account: config.twitch.account,
      channels: config.twitch.channels,
      activeChannelLogin: config.twitch.activeChannelLogin,
      setAccount,
      addChannel,
      updateChannel,
      removeChannel,
      setActiveChannel,
      reorderChannels,
    }),
    [
      config,
      isHydrating,
      setAccount,
      addChannel,
      updateChannel,
      removeChannel,
      setActiveChannel,
      reorderChannels,
    ]
  )

  return <PeepochatContext.Provider value={value}>{children}</PeepochatContext.Provider>
}

export function usePeepochat() {
  const value = useContext(PeepochatContext)
  if (!value) {
    throw new Error('usePeepochat must be used within PeepochatProvider')
  }
  return value
}
