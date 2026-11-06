import { useEffect, useRef } from 'react'

import {
  BackgroundConnection,
  type ChatNotificationOptions,
} from '../../../modules/background-connection'
import { usePeepochat } from '@/context/peepochat-context'
import { chatEvents } from '@/lib/chat/chat-events'
import { chatStore } from '@/lib/chat/chat-store'
import { devChatLogger } from '@/lib/dev-logger'
import {
  addLiveNotification,
  addMissedPingNotifications,
  addPingNotification,
  formatLiveNotificationText,
  hydrateNotificationCenter,
  markChannelNotificationsRead,
  resetNotificationCenter,
} from '@/lib/notifications/notification-center'
import { openChannelUrl } from '@/lib/notifications/open-channel'
import { isLiveNotificationsEnabledForChannel } from '@/lib/peepochat/config'
import { resolveUserAvatar } from '@/lib/twitch/user-avatars'

const AVATAR_LOOKUP_TIMEOUT_MS = 3_000

export function useNotifications() {
  const { account, config } = usePeepochat()
  const configRef = useRef(config)
  const accountRef = useRef(account)
  useEffect(() => {
    configRef.current = config
    accountRef.current = account
  }, [config, account])

  const signedIn = Boolean(account)
  useEffect(() => {
    if (signedIn) {
      void hydrateNotificationCenter()
      return
    }
    resetNotificationCenter()
    BackgroundConnection?.cancelAllChatNotifications?.()
  }, [signedIn])

  useEffect(() => {
    const channelLabel = (login: string) => {
      const channel = configRef.current.twitch.channels.find((entry) => entry.login === login)
      return channel?.displayName || login
    }

    const readGenerations = new Map<string, number>()
    const readGeneration = (channel: string) => readGenerations.get(channel) ?? 0

    const lookUpAvatar = async (login: string, preferred?: string) => {
      if (!configRef.current.highlights.notificationAvatarsEnabled) return undefined
      if (preferred) return preferred
      try {
        const url = await resolveUserAvatar(login, accountRef.current, AVATAR_LOOKUP_TIMEOUT_MS)
        return url ?? undefined
      } catch {
        return undefined
      }
    }

    const showWithAvatar = async (
      options: Omit<ChatNotificationOptions, 'avatarUrl'>,
      avatarLogin: string,
      preferredAvatar?: string,
    ) => {
      const generation = readGeneration(options.channelLogin)
      const avatarUrl = await lookUpAvatar(avatarLogin, preferredAvatar)
      if (readGeneration(options.channelLogin) !== generation) return false
      if (!accountRef.current || !configRef.current.highlights.systemNotificationsEnabled) {
        return false
      }
      return Boolean(BackgroundConnection?.showChatNotification?.({ ...options, avatarUrl }))
    }

    const unsubscribeMention = chatEvents.on(
      'mention',
      ({ channel, message, ping, source, inBackground }) => {
        const notification = {
          channelLogin: channel,
          messageId: message.id,
          userName: message.userName,
          displayName: message.displayName || message.userName,
          text: message.text,
          receivedAt: message.receivedAt,
          ruleId: ping.ruleId,
          matchPattern: ping.pattern,
        }
        if (source !== 'live') {
          addMissedPingNotifications([notification])
          return
        }

        const visible = chatStore.visibleChannel === channel
        const added = addPingNotification({
          ...notification,
          readAt: visible ? new Date().toISOString() : null,
        })
        const { highlights } = configRef.current
        if (!added || !inBackground || !ping.notify) return
        if (!highlights.systemNotificationsEnabled || !highlights.pingPushNotificationsEnabled)
          return
        void showWithAvatar(
          {
            kind: 'ping',
            key: `ping:${channel}:${message.id}`,
            channelLogin: channel,
            title: `${notification.displayName} pinged you in #${channelLabel(channel)}`,
            body: message.text,
            url: openChannelUrl(channel),
          },
          message.userName,
        ).then((shown) => devChatLogger.debug('notify:ping-shown', { channel, shown }))
      },
    )

    const unsubscribeLive = chatEvents.on('live', ({ channel, stream, inBackground }) => {
      const config = configRef.current
      if (!isLiveNotificationsEnabledForChannel(config, channel)) return
      const visible = chatStore.visibleChannel === channel
      const wentLiveAt = stream.startedAt || new Date().toISOString()
      const added = addLiveNotification({
        channelLogin: channel,
        title: stream.title,
        gameName: stream.gameName || undefined,
        wentLiveAt,
        readAt: visible ? new Date().toISOString() : null,
      })
      if (!added || !inBackground || !config.highlights.systemNotificationsEnabled) return
      const channelAvatar = config.twitch.channels.find(
        (entry) => entry.login === channel,
      )?.profileImageUrl
      void showWithAvatar(
        {
          kind: 'live',
          key: `live:${channel}:${wentLiveAt}`,
          channelLogin: channel,
          title: `${channelLabel(channel)} just went live!`,
          body: formatLiveNotificationText(stream.gameName, stream.title),
          url: openChannelUrl(channel),
        },
        channel,
        channelAvatar || undefined,
      ).then((shown) => devChatLogger.debug('notify:live-shown', { channel, shown }))
    })

    const unsubscribeRead = chatEvents.on('read', ({ channel }) => {
      readGenerations.set(channel, readGeneration(channel) + 1)
      markChannelNotificationsRead(channel)
      BackgroundConnection?.cancelChannelNotifications?.(channel)
    })

    return () => {
      unsubscribeMention()
      unsubscribeLive()
      unsubscribeRead()
    }
  }, [])
}
