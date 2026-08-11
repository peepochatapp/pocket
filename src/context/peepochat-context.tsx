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
  removeItem,
  setJsonItem,
  setSecureItem,
} from '@/lib/peepochat/storage'
import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'

const ACCESS_TOKEN_KEY = 'twitch_access_token'
const REFRESH_TOKEN_KEY = 'twitch_refresh_token'

type PeepochatContextValue = {
  config: AppConfig
  isHydrating: boolean
  account: TwitchAccount | null
  channels: TwitchChannel[]
  activeChannelLogin: string
  setAccount: (account: TwitchAccount | null) => Promise<void>
  addChannel: (channel: TwitchChannel) => void
  removeChannel: (login: string) => void
  setActiveChannel: (login: string) => void
  reorderChannels: (orderedLogins: string[]) => void
}

const PeepochatContext = createContext<PeepochatContextValue | null>(null)

export function PeepochatProvider({ children }: PropsWithChildren) {
  const [config, setConfig] = useState<AppConfig>(createDefaultConfig)
  const [isHydrating, setIsHydrating] = useState(true)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    let cancelled = false

    ;(async () => {
      const stored = await getJsonItem<unknown>(PEEPOCHAT_POCKET_STORAGE_KEY)
      const parsed = parseAppConfig(stored) ?? createDefaultConfig()
      const token = await getSecureItem(ACCESS_TOKEN_KEY)
      const refreshToken = await getSecureItem(REFRESH_TOKEN_KEY)

      if (cancelled) return

      if (parsed.twitch.account && token) {
        parsed.twitch.account = {
          ...parsed.twitch.account,
          accessToken: token,
          refreshToken,
        }
      } else if (parsed.twitch.account && !token) {
        parsed.twitch.account = null
      }

      setConfig(normalizeConfig(parsed))
      setIsHydrating(false)
    })()

    return () => {
      cancelled = true
    }
  }, [])

  const persistConfig = useCallback((next: AppConfig) => {
    setConfig(next)
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => {
      const toStore: AppConfig = {
        ...next,
        updatedAt: new Date().toISOString(),
        twitch: {
          ...next.twitch,
          account: next.twitch.account
            ? {
                ...next.twitch.account,
                accessToken: '',
                refreshToken: null,
              }
            : null,
        },
      }
      void setJsonItem(PEEPOCHAT_POCKET_STORAGE_KEY, toStore)
    }, 250)
  }, [])

  const setAccount = useCallback(
    async (account: TwitchAccount | null) => {
      if (account?.accessToken) {
        await setSecureItem(ACCESS_TOKEN_KEY, account.accessToken)
        await setSecureItem(REFRESH_TOKEN_KEY, account.refreshToken)
      } else {
        await setSecureItem(ACCESS_TOKEN_KEY, null)
        await setSecureItem(REFRESH_TOKEN_KEY, null)
      }

      persistConfig(
        normalizeConfig({
          ...config,
          twitch: {
            ...config.twitch,
            account,
          },
        })
      )
    },
    [config, persistConfig]
  )

  const addChannel = useCallback(
    (channel: TwitchChannel) => {
      const login = normalizeChannelLogin(channel.login)
      if (!login) return

      const existing = config.twitch.channels.filter((c) => c.login !== login)
      persistConfig(
        normalizeConfig({
          ...config,
          twitch: {
            ...config.twitch,
            channels: [...existing, { ...channel, login }],
            activeChannelLogin: login,
          },
        })
      )
    },
    [config, persistConfig]
  )

  const removeChannel = useCallback(
    (login: string) => {
      const normalized = normalizeChannelLogin(login)
      const channels = config.twitch.channels.filter(
        (channel) => channel.login !== normalized
      )
      const activeChannelLogin =
        config.twitch.activeChannelLogin === normalized
          ? (channels[0]?.login ?? '')
          : config.twitch.activeChannelLogin

      persistConfig(
        normalizeConfig({
          ...config,
          twitch: {
            ...config.twitch,
            channels,
            activeChannelLogin,
          },
        })
      )
    },
    [config, persistConfig]
  )

  const setActiveChannel = useCallback(
    (login: string) => {
      const normalized = normalizeChannelLogin(login)
      if (!normalized) return
      persistConfig(
        normalizeConfig({
          ...config,
          twitch: {
            ...config.twitch,
            activeChannelLogin: normalized,
          },
        })
      )
    },
    [config, persistConfig]
  )

  const reorderChannels = useCallback(
    (orderedLogins: string[]) => {
      const byLogin = new Map(
        config.twitch.channels.map((channel) => [channel.login, channel])
      )
      const ordered = orderedLogins
        .map((login) => byLogin.get(normalizeChannelLogin(login)))
        .filter((channel): channel is TwitchChannel => Boolean(channel))

      for (const channel of config.twitch.channels) {
        if (!ordered.some((entry) => entry.login === channel.login)) {
          ordered.push(channel)
        }
      }

      persistConfig(
        normalizeConfig({
          ...config,
          twitch: {
            ...config.twitch,
            channels: ordered,
          },
        })
      )
    },
    [config, persistConfig]
  )

  const value = useMemo<PeepochatContextValue>(
    () => ({
      config,
      isHydrating,
      account: config.twitch.account,
      channels: config.twitch.channels,
      activeChannelLogin: config.twitch.activeChannelLogin,
      setAccount,
      addChannel,
      removeChannel,
      setActiveChannel,
      reorderChannels,
    }),
    [
      config,
      isHydrating,
      setAccount,
      addChannel,
      removeChannel,
      setActiveChannel,
      reorderChannels,
    ]
  )

  return (
    <PeepochatContext.Provider value={value}>
      {children}
    </PeepochatContext.Provider>
  )
}

export function usePeepochat() {
  const value = useContext(PeepochatContext)
  if (!value) {
    throw new Error('usePeepochat must be used within PeepochatProvider')
  }
  return value
}

export async function clearPersistedConfig() {
  await removeItem(PEEPOCHAT_POCKET_STORAGE_KEY)
  await setSecureItem(ACCESS_TOKEN_KEY, null)
  await setSecureItem(REFRESH_TOKEN_KEY, null)
}
