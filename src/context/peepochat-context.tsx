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

import { Appearance, AppState } from 'react-native'

import { chatStore } from '@/lib/chat/chat-store'
import { applyBackup, type ParsedBackup } from '@/lib/peepochat/backup'
import {
  createDefaultConfig,
  normalizeConfig,
  parseAppConfig,
  PEEPOCHAT_POCKET_STORAGE_KEY,
  type AppConfig,
  type SettingsSection,
  type TwitchAccount,
  type TwitchChannel,
} from '@/lib/peepochat/config'
import { findSplit, insertBesideSplits, pairChannels, type ChatSplit } from '@/lib/peepochat/splits'
import {
  getJsonItem,
  getSecureItem,
  removeItem,
  setJsonItem,
  setSecureItem,
} from '@/lib/peepochat/storage'
import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'
import { setDynamicColorsEnabled } from '@/lib/theme/dynamic-colors'

const ACCESS_TOKEN_KEY = 'twitch_access_token'
const LEGACY_REFRESH_TOKEN_KEY = 'twitch_refresh_token'
const SAVE_DEBOUNCE_MS = 250
const SETUP_COMPLETE_KEY = 'peepochat-pocket::setup-complete'

type PeepochatContextValue = {
  config: AppConfig
  isHydrating: boolean
  setupComplete: boolean
  completeSetup: () => void
  account: TwitchAccount | null
  channels: TwitchChannel[]
  splits: ChatSplit[]
  activeChannelLogin: string
  setAccount: (account: TwitchAccount | null) => Promise<void>
  addChannel: (channel: TwitchChannel) => void
  updateChannel: (login: string, patch: Partial<TwitchChannel>) => void
  removeChannel: (login: string) => void
  restoreChannel: (
    channel: TwitchChannel,
    index: number,
    makeActive: boolean,
    split: ChatSplit | null,
  ) => void
  splitChannels: (first: string, second: string) => void
  unsplitChannels: (splitId: string) => void
  setActiveChannel: (login: string) => void
  reorderChannels: (orderedLogins: string[]) => void
  updateSettings: <K extends SettingsSection>(
    section: K,
    patch: Partial<AppConfig[K]> | ((current: AppConfig[K]) => Partial<AppConfig[K]>),
  ) => void
  restoreBackup: (backup: ParsedBackup) => void
  resetSettings: () => void
  restoreSettings: (previous: AppConfig) => void
  deleteAllData: () => Promise<void>
}

const PeepochatContext = createContext<PeepochatContextValue | null>(null)

function withTwitch(config: AppConfig, patch: Partial<AppConfig['twitch']>): AppConfig {
  return normalizeConfig({ ...config, twitch: { ...config.twitch, ...patch } })
}

export function PeepochatProvider({ children }: PropsWithChildren) {
  const [config, setConfig] = useState<AppConfig>(createDefaultConfig)
  const [isHydrating, setIsHydrating] = useState(true)
  const [setupComplete, setSetupComplete] = useState(false)
  const hydrated = useRef(false)
  const pendingSave = useRef<(() => void) | null>(null)

  useEffect(() => {
    let cancelled = false

    void (async () => {
      const [stored, token, storedSetupComplete] = await Promise.all([
        getJsonItem<unknown>(PEEPOCHAT_POCKET_STORAGE_KEY),
        getSecureItem(ACCESS_TOKEN_KEY),
        getJsonItem<boolean>(SETUP_COMPLETE_KEY),
        setSecureItem(LEGACY_REFRESH_TOKEN_KEY, null).catch(() => {}),
      ])
      if (cancelled) return

      const parsed = stored ? parseAppConfig(stored) : createDefaultConfig()
      parsed.twitch.account =
        parsed.twitch.account && token ? { ...parsed.twitch.account, accessToken: token } : null

      if (parsed.twitch.account) await chatStore.restoreCache()
      if (cancelled) return

      hydrated.current = true
      setSetupComplete(
        storedSetupComplete ?? Boolean(parsed.twitch.account || parsed.twitch.channels.length > 0),
      )
      setConfig(normalizeConfig(parsed))
      setIsHydrating(false)
    })()

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!hydrated.current) return
    const save = () => {
      pendingSave.current = null
      const account = config.twitch.account
      setJsonItem(PEEPOCHAT_POCKET_STORAGE_KEY, {
        ...config,
        updatedAt: new Date().toISOString(),
        twitch: {
          ...config.twitch,
          account: account ? { ...account, accessToken: '' } : null,
        },
      } satisfies AppConfig).catch(() => {})
    }
    pendingSave.current = save
    const timer = setTimeout(save, SAVE_DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      if (pendingSave.current === save) pendingSave.current = null
    }
  }, [config])

  // JS timers stop in the background, so save now in case Android closes Pocket there.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') pendingSave.current?.()
    })
    return () => subscription.remove()
  }, [])

  const theme = config.appearance.theme
  useEffect(() => {
    Appearance.setColorScheme?.(theme === 'system' ? 'unspecified' : theme)
  }, [theme])

  const dynamicColors = config.appearance.dynamicColors
  useEffect(() => {
    setDynamicColorsEnabled(dynamicColors)
  }, [dynamicColors])

  const updateSettings = useCallback<PeepochatContextValue['updateSettings']>((section, patch) => {
    setConfig((prev) => {
      const current = prev[section]
      const changes = typeof patch === 'function' ? patch(current) : patch
      return normalizeConfig({ ...prev, [section]: { ...current, ...changes } })
    })
  }, [])

  const restoreBackup = useCallback((backup: ParsedBackup) => {
    setConfig((prev) => applyBackup(prev, backup))
  }, [])

  const resetSettings = useCallback(() => {
    setConfig((prev) => {
      const defaults = createDefaultConfig()
      return normalizeConfig({ ...defaults, twitch: prev.twitch })
    })
  }, [])

  const restoreSettings = useCallback((previous: AppConfig) => {
    setConfig((prev) => normalizeConfig({ ...previous, twitch: prev.twitch }))
  }, [])

  const completeSetup = useCallback(() => {
    setSetupComplete(true)
    void setJsonItem(SETUP_COMPLETE_KEY, true)
  }, [])

  const deleteAllData = useCallback(async () => {
    await Promise.all([
      removeItem(PEEPOCHAT_POCKET_STORAGE_KEY),
      removeItem(SETUP_COMPLETE_KEY),
      setSecureItem(ACCESS_TOKEN_KEY, null),
    ])
    setSetupComplete(false)
    setConfig(createDefaultConfig())
  }, [])

  const setAccount = useCallback(async (account: TwitchAccount | null) => {
    await setSecureItem(ACCESS_TOKEN_KEY, account?.accessToken || null)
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
      }),
    )
  }, [])

  const updateChannel = useCallback((login: string, patch: Partial<TwitchChannel>) => {
    const normalized = normalizeChannelLogin(login)
    setConfig((prev) =>
      withTwitch(prev, {
        channels: prev.twitch.channels.map((channel) =>
          channel.login === normalized ? { ...channel, ...patch, login: normalized } : channel,
        ),
      }),
    )
  }, [])

  const removeChannel = useCallback((login: string) => {
    const normalized = normalizeChannelLogin(login)
    setConfig((prev) => {
      const index = prev.twitch.channels.findIndex((channel) => channel.login === normalized)
      const channels = prev.twitch.channels.filter((channel) => channel.login !== normalized)
      const activeChannelLogin =
        prev.twitch.activeChannelLogin === normalized
          ? (findSplit(prev.twitch.splits, normalized)?.channels.find(
              (entry) => entry !== normalized,
            ) ??
            channels[Math.max(0, index - 1)]?.login ??
            '')
          : prev.twitch.activeChannelLogin
      return withTwitch(prev, { channels, activeChannelLogin })
    })
  }, [])

  const restoreChannel = useCallback(
    (channel: TwitchChannel, index: number, makeActive: boolean, split: ChatSplit | null) => {
      setConfig((prev) => {
        if (prev.twitch.channels.some((existing) => existing.login === channel.login)) return prev
        const { splits } = prev.twitch
        return withTwitch(prev, {
          channels: insertBesideSplits(prev.twitch.channels, splits, channel, index),
          splits: split ? [...splits, split] : splits,
          activeChannelLogin:
            makeActive || !prev.twitch.activeChannelLogin
              ? channel.login
              : prev.twitch.activeChannelLogin,
        })
      })
    },
    [],
  )

  const splitChannels = useCallback((first: string, second: string) => {
    setConfig((prev) => {
      const paired = pairChannels(
        prev.twitch.channels,
        prev.twitch.splits,
        normalizeChannelLogin(first),
        normalizeChannelLogin(second),
      )
      return paired ? withTwitch(prev, paired) : prev
    })
  }, [])

  const unsplitChannels = useCallback((splitId: string) => {
    setConfig((prev) =>
      withTwitch(prev, { splits: prev.twitch.splits.filter((split) => split.id !== splitId) }),
    )
  }, [])

  const setActiveChannel = useCallback((login: string) => {
    const normalized = normalizeChannelLogin(login)
    if (!normalized) return
    setConfig((prev) =>
      prev.twitch.activeChannelLogin === normalized
        ? prev
        : withTwitch(prev, { activeChannelLogin: normalized }),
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
      setupComplete,
      completeSetup,
      account: config.twitch.account,
      channels: config.twitch.channels,
      splits: config.twitch.splits,
      activeChannelLogin: config.twitch.activeChannelLogin,
      setAccount,
      addChannel,
      updateChannel,
      removeChannel,
      restoreChannel,
      splitChannels,
      unsplitChannels,
      setActiveChannel,
      reorderChannels,
      updateSettings,
      restoreBackup,
      resetSettings,
      restoreSettings,
      deleteAllData,
    }),
    [
      config,
      isHydrating,
      setupComplete,
      completeSetup,
      setAccount,
      addChannel,
      updateChannel,
      removeChannel,
      restoreChannel,
      splitChannels,
      unsplitChannels,
      setActiveChannel,
      reorderChannels,
      updateSettings,
      restoreBackup,
      resetSettings,
      restoreSettings,
      deleteAllData,
    ],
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
