import { useCallback, useEffect, useState } from 'react'
import { AppState } from 'react-native'

import {
  SettingsButtonRow,
  SettingsGroup,
  SettingsNote,
  SettingsPage,
  SettingsSection,
  SettingsSwitchRow,
} from '@/components/settings/settings-primitives'
import { usePeepochat } from '@/context/peepochat-context'
import { requestNotificationPermission } from '@/hooks/chat/use-background-connection'

import { BackgroundConnection } from '../../../../modules/background-connection'

// Placeholder copy until the low-end device options are designed. Nothing here is saved.
const SECTIONS = [
  {
    title: 'Lorem ipsum',
    description: 'Dolor sit amet, consectetur adipiscing elit.',
    rows: [
      { title: 'Lorem ipsum dolor', description: 'Sed do eiusmod tempor incididunt ut labore et dolore.' },
      { title: 'Consectetur adipiscing', description: 'Ut enim ad minim veniam, quis nostrud exercitation.' },
    ],
  },
  {
    title: 'Dolor sit amet',
    description: 'Duis aute irure dolor in reprehenderit in voluptate.',
    rows: [
      { title: 'Excepteur sint occaecat', description: 'Cupidatat non proident, sunt in culpa qui officia.' },
      { title: 'Velit esse cillum', description: 'Fugiat nulla pariatur, ullamco laboris nisi ut aliquip.' },
    ],
  },
]

type SystemStatus = { notifications: boolean }

function readStatus(): SystemStatus | null {
  const module = BackgroundConnection
  if (!module) return null
  return {
    notifications: module.areNotificationsEnabled(),
  }
}

/** Android permission state, re-read when the user comes back from system settings. */
function useSystemStatus() {
  const [status, setStatus] = useState(readStatus)
  const refresh = useCallback(() => setStatus(readStatus()), [])
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh()
    })
    return () => subscription.remove()
  }, [refresh])
  return { status, refresh }
}

function BackgroundSection() {
  const { config, updateSettings } = usePeepochat()
  const enabled = config.performance.stayConnectedInBackground
  const { status, refresh } = useSystemStatus()

  const setEnabled = (stayConnectedInBackground: boolean) => {
    updateSettings('performance', { stayConnectedInBackground })
    if (stayConnectedInBackground) void requestNotificationPermission(true).then(refresh)
  }

  const allowNotifications = async () => {
    const granted = await requestNotificationPermission(true)
    // Android stops showing the prompt after it's been declined twice.
    if (!granted) BackgroundConnection?.openNotificationSettings()
    refresh()
  }

  return (
    <SettingsSection title="Background" description="What Pocket does after you leave it.">
      <SettingsGroup>
        <SettingsSwitchRow
          icon="plug"
          title="Stay connected in background"
          description="Keeps chat connected while Pocket is closed. Shows a silent notification; dismissing it won't disconnect."
          value={enabled}
          onValueChange={setEnabled}
        />
        {enabled && status && !status.notifications ? (
          <SettingsButtonRow
            icon="bell"
            label="Allow notifications"
            description="Without this, Android hides the notification that shows Pocket is connected."
            onPress={() => void allowNotifications()}
          />
        ) : null}
        {enabled && !status ? (
          <SettingsNote>{"This build of Pocket can't run in the background yet. Install a newer build."}</SettingsNote>
        ) : null}
      </SettingsGroup>
    </SettingsSection>
  )
}

export function PerformancePage() {
  return (
    <SettingsPage>
      <BackgroundSection />
      {SECTIONS.map((section) => (
        <SettingsSection key={section.title} title={section.title} description={section.description} soon>
          <SettingsGroup>
            {section.rows.map((row) => (
              <SettingsSwitchRow
                key={row.title}
                title={row.title}
                description={row.description}
                value={false}
                onValueChange={() => {}}
                disabled
              />
            ))}
          </SettingsGroup>
        </SettingsSection>
      ))}
    </SettingsPage>
  )
}
