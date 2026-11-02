import { useEffect, useRef } from 'react'

import { BackgroundConnection } from '../../../modules/background-connection'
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

/**
 * Feeds chat events into the notification center, and posts Android
 * notifications for pings and go-lives while Pocket is in the background (as
 * Peepochat only notifies while its tab isn't focused). Mount once at the app root.
 */
export function useNotifications() {
  const { account, config } = usePeepochat()
  const configRef = useRef(config)
  useEffect(() => {
    configRef.current = config
  }, [config])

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

    const unsubscribeMention = chatEvents.on('mention', ({ channel, message, ping, source, inBackground }) => {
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
      const added = addPingNotification({ ...notification, readAt: visible ? new Date().toISOString() : null })
      const { highlights } = configRef.current
      if (!added || !inBackground || !ping.notify) return
      if (!highlights.systemNotificationsEnabled || !highlights.pingPushNotificationsEnabled) return
      const shown = BackgroundConnection?.showChatNotification?.({
        kind: 'ping',
        key: `ping:${channel}:${message.id}`,
        channelLogin: channel,
        title: `${notification.displayName} pinged you in #${channelLabel(channel)}`,
        body: message.text,
        url: openChannelUrl(channel),
      })
      devChatLogger.debug('notify:ping-shown', { channel, shown: Boolean(shown) })
    })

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
      const shown = BackgroundConnection?.showChatNotification?.({
        kind: 'live',
        key: `live:${channel}:${wentLiveAt}`,
        channelLogin: channel,
        title: `${channelLabel(channel)} just went live!`,
        body: formatLiveNotificationText(stream.gameName, stream.title),
        url: openChannelUrl(channel),
      })
      devChatLogger.debug('notify:live-shown', { channel, shown: Boolean(shown) })
    })

    const unsubscribeRead = chatEvents.on('read', ({ channel }) => {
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
