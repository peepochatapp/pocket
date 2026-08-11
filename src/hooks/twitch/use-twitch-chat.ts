import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { usePeepochat } from '@/context/peepochat-context'
import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'
import {
  TwitchChatClient,
  type TwitchChatMessage,
  type TwitchSystemMessage,
} from '@/lib/twitch/twitch-chat'

export type ChatTimelineItem =
  | { kind: 'chat'; message: TwitchChatMessage }
  | { kind: 'system'; message: TwitchSystemMessage }

type RoomTimeline = {
  items: ChatTimelineItem[]
  ids: Set<string>
}

function emptyRoom(): RoomTimeline {
  return { items: [], ids: new Set() }
}

export function useTwitchChat() {
  const { account, channels, activeChannelLogin, config } = usePeepochat()
  const [timelines, setTimelines] = useState<Record<string, RoomTimeline>>({})
  const [connectionState, setConnectionState] = useState<{
    connected: boolean
    lastError: string | null
  }>({ connected: false, lastError: null })

  const readClientRef = useRef<TwitchChatClient | null>(null)
  const sendClientRef = useRef<TwitchChatClient | null>(null)
  const maxMessages = config.chat.maxLiveMessagesPerChannel

  const channelLogins = useMemo(
    () => channels.map((channel) => channel.login),
    [channels]
  )

  const appendItem = useCallback(
    (channel: string, item: ChatTimelineItem) => {
      const login = normalizeChannelLogin(channel)
      if (!login) return

      setTimelines((prev) => {
        const room = prev[login] ?? emptyRoom()
        const id =
          item.kind === 'chat' ? item.message.id : item.message.id
        if (room.ids.has(id)) {
          return prev
        }

        const nextItems = [...room.items, item]
        const nextIds = new Set(room.ids)
        nextIds.add(id)

        while (nextItems.length > maxMessages) {
          const removed = nextItems.shift()
          if (removed) {
            nextIds.delete(
              removed.kind === 'chat' ? removed.message.id : removed.message.id
            )
          }
        }

        return {
          ...prev,
          [login]: { items: nextItems, ids: nextIds },
        }
      })
    },
    [maxMessages]
  )

  useEffect(() => {
    const readClient = new TwitchChatClient((event) => {
      switch (event.type) {
        case 'connected':
          setConnectionState({ connected: true, lastError: null })
          break
        case 'disconnected':
        case 'connection-lost':
          setConnectionState((prev) => ({
            connected: false,
            lastError:
              event.type === 'connection-lost'
                ? event.reason
                : (event.reason ?? prev.lastError),
          }))
          break
        case 'message':
          appendItem(event.message.channel, {
            kind: 'chat',
            message: event.message,
          })
          break
        case 'system':
          if (event.message.channel) {
            appendItem(event.message.channel, {
              kind: 'system',
              message: event.message,
            })
          }
          break
        case 'clear-msg':
          setTimelines((prev) => {
            const login = normalizeChannelLogin(event.event.channel)
            const room = prev[login]
            if (!room) return prev
            return {
              ...prev,
              [login]: {
                ...room,
                items: room.items.map((item) => {
                  if (
                    item.kind === 'chat' &&
                    item.message.id === event.event.messageId
                  ) {
                    return {
                      ...item,
                      message: {
                        ...item.message,
                        deletedAt: new Date().toISOString(),
                      },
                    }
                  }
                  return item
                }),
              },
            }
          })
          break
        case 'error':
          setConnectionState((prev) => ({
            ...prev,
            lastError: event.text,
          }))
          break
        default:
          break
      }
    }, 'read')

    const sendClient = new TwitchChatClient(() => {}, 'send')

    readClientRef.current = readClient
    sendClientRef.current = sendClient

    return () => {
      readClient.close()
      sendClient.close()
      readClientRef.current = null
      sendClientRef.current = null
    }
  }, [appendItem])

  useEffect(() => {
    const readClient = readClientRef.current
    if (!readClient) return

    if (channelLogins.length === 0) {
      readClient.close()
      setConnectionState({ connected: false, lastError: null })
      return
    }

    readClient.setChannels(channelLogins)
  }, [channelLogins])

  useEffect(() => {
    const sendClient = sendClientRef.current
    if (!sendClient) return

    if (!account?.accessToken || !account.login) {
      sendClient.close()
      return
    }

    sendClient.openSendSession({
      accessToken: account.accessToken,
      nick: account.login,
    })
  }, [account?.accessToken, account?.login])

  const activeItems = useMemo(() => {
    const login = normalizeChannelLogin(activeChannelLogin)
    return timelines[login]?.items ?? []
  }, [activeChannelLogin, timelines])

  const sendMessage = useCallback(
    (text: string) => {
      const login = normalizeChannelLogin(activeChannelLogin)
      const sendClient = sendClientRef.current
      if (!login || !sendClient) return false
      return sendClient.sendMessage(login, text)
    },
    [activeChannelLogin]
  )

  return {
    items: activeItems,
    connectionState,
    sendMessage,
    activeChannelLogin,
  }
}
