import { useCallback, useEffect, useState } from 'react'
import { AppState } from 'react-native'

import { BackgroundConnection } from '../../../../modules/background-connection'
import {
  SettingsButtonRow,
  SettingsGroup,
  SettingsPage,
  SettingsSection,
  SettingsSwitchRow,
} from '@/components/settings/settings-primitives'
import { Icon } from '@/components/ui/icon'
import { usePeepochat } from '@/context/peepochat-context'
import {
  getNotificationAccess,
  requestNotificationAccess,
  type NotificationAccess,
} from '@/hooks/chat/use-background-connection'
import { useTheme } from '@/hooks/use-theme'

/** Android's notification access, rechecked on coming back from system settings. */
function useNotificationAccess() {
  const [access, setAccess] = useState<NotificationAccess | null>(null)
  const refresh = useCallback(() => {
    void getNotificationAccess().then(setAccess)
  }, [])
  useEffect(() => {
    refresh()
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh()
    })
    return () => subscription.remove()
  }, [refresh])
  const request = useCallback(async () => {
    const next = await requestNotificationAccess()
    setAccess(next)
  }, [])
  return [access, request] as const
}

export function NotificationsPage() {
  const colors = useTheme()
  const { config, updateSettings } = usePeepochat()
  const { highlights } = config
  const [access, requestAccess] = useNotificationAccess()

  const wanted = highlights.systemNotificationsEnabled
  // Until Android has answered, trust the setting so the switch doesn't flicker.
  const systemOn = wanted && (access === null || access === 'allowed')

  const setSystemNotifications = (enabled: boolean) => {
    updateSettings('highlights', { systemNotificationsEnabled: enabled })
    if (!enabled) {
      BackgroundConnection?.cancelAllChatNotifications?.()
      return
    }
    if (access !== 'allowed') void requestAccess()
  }

  return (
    <SettingsPage>
      <SettingsSection
        title="System notifications"
        description="Android notifications for pings and go-lives while Pocket is in the background. The notification center collects them either way.">
        {wanted && access === 'blocked' ? (
          <SettingsGroup>
            <SettingsButtonRow
              icon="bellOff"
              label="Open notification settings"
              description="Android is blocking notifications from Pocket and won't let it ask again. Turn them on in Pocket's notification settings."
              onPress={() => BackgroundConnection?.openNotificationSettings()}
              trailing={<Icon name="open" size={18} color={colors.textSecondary} />}
            />
          </SettingsGroup>
        ) : null}
        <SettingsGroup>
          <SettingsSwitchRow
            icon="bell"
            title="System notifications"
            description={
              wanted && access === 'ask'
                ? 'Pocket needs permission to notify you. Turn this on to ask.'
                : 'Turn off to keep everything in the notification center only.'
            }
            value={systemOn}
            onValueChange={setSystemNotifications}
          />
          <SettingsSwitchRow
            icon="bellBadge"
            title="Ping notifications"
            description="When someone mentions you or a custom ping matches."
            disabled={!systemOn}
            value={highlights.pingPushNotificationsEnabled}
            onValueChange={(pingPushNotificationsEnabled) =>
              updateSettings('highlights', { pingPushNotificationsEnabled })
            }
          />
          <SettingsSwitchRow
            icon="live"
            title="Live notifications"
            description={
              highlights.liveIndicatorsEnabled
                ? 'When a channel in your list goes live. Channels can override this from their menu.'
                : 'Turn on live indicators to use this.'
            }
            disabled={!highlights.liveIndicatorsEnabled}
            value={highlights.liveIndicatorsEnabled && highlights.livePushNotificationsEnabled}
            onValueChange={(livePushNotificationsEnabled) =>
              updateSettings('highlights', { livePushNotificationsEnabled })
            }
          />
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection title="Indicators" description="Badges on channel icons in the sidebar.">
        <SettingsGroup>
          <SettingsSwitchRow
            title="Unread indicators"
            description="Dots on channels with new messages. Channels can override this from their menu."
            value={highlights.unreadIndicatorsEnabled}
            onValueChange={(unreadIndicatorsEnabled) => updateSettings('highlights', { unreadIndicatorsEnabled })}
          />
          <SettingsSwitchRow
            title="Live indicators"
            description="A LIVE tag on channels that are streaming."
            value={highlights.liveIndicatorsEnabled}
            onValueChange={(liveIndicatorsEnabled) => updateSettings('highlights', { liveIndicatorsEnabled })}
          />
        </SettingsGroup>
      </SettingsSection>
    </SettingsPage>
  )
}
