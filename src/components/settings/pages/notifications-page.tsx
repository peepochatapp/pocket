import {
  SettingsGroup,
  SettingsPage,
  SettingsSection,
  SettingsSwitchRow,
} from '@/components/settings/settings-primitives'
import { usePeepochat } from '@/context/peepochat-context'

export function NotificationsPage() {
  const { config, updateSettings } = usePeepochat()
  const { highlights } = config

  return (
    <SettingsPage>
      <SettingsSection title="Notifications" description="Alerts while Pocket is in the background." soon>
        <SettingsGroup>
          <SettingsSwitchRow
            icon="bellBadge"
            title="Ping notifications"
            description="When someone mentions you or a custom ping matches."
            value={highlights.pingPushNotificationsEnabled}
            onValueChange={(pingPushNotificationsEnabled) =>
              updateSettings('highlights', { pingPushNotificationsEnabled })
            }
          />
          <SettingsSwitchRow
            icon="bell"
            title="Live notifications"
            description={
              highlights.liveIndicatorsEnabled
                ? 'When a channel in your list goes live.'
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
