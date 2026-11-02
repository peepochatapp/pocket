import { useCallback, useEffect, useState } from 'react'
import { AppState } from 'react-native'

import { useOpenSettingsPage } from '@/components/settings/settings-navigation'
import {
  SettingsButtonRow,
  SettingsGroup,
  SettingsNote,
  SettingsPage,
  SettingsSection,
  SettingsSelectRow,
  SettingsSwitchRow,
  type SelectOption,
} from '@/components/settings/settings-primitives'
import { Icon } from '@/components/ui/icon'
import { usePeepochat } from '@/context/peepochat-context'
import { usePerformance } from '@/context/performance-context'
import { requestNotificationPermission } from '@/hooks/chat/use-background-connection'
import { useTheme } from '@/hooks/use-theme'
import type {
  ChatUpdateSpeed,
  EmoteQuality,
  KeepScreenOn,
  SevenTvPause,
  SystemToggle,
} from '@/lib/peepochat/config'

import { BackgroundConnection } from '../../../../modules/background-connection'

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

const SEVENTV_PAUSE_OPTIONS: SelectOption<SevenTvPause>[] = [
  { value: 'never', label: 'Never', description: 'Stay subscribed the whole time.' },
  { value: '1', label: 'After 1 minute' },
  { value: '5', label: 'After 5 minutes' },
  { value: '15', label: 'After 15 minutes' },
  { value: '60', label: 'After 1 hour' },
]

function BackgroundSection() {
  const { config, updateSettings } = usePeepochat()
  const performance = usePerformance()
  const enabled = config.performance.stayConnectedInBackground
  const { status, refresh } = useSystemStatus()
  const { emotes } = config.chat
  const liveEmotes = emotes.seventvEnabled && emotes.liveEmoteUpdatesEnabled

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

  let pauseDescription = 'Stops listening for 7TV emote changes while Pocket is closed. Catches up when you come back.'
  if (!liveEmotes) pauseDescription = 'Turn on 7TV real-time emote updates in Services to use this.'
  else if (performance.batterySaver) pauseDescription = 'Battery saver pauses them after a minute.'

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
        <SettingsSelectRow
          icon="pause"
          title="Pause live emote updates"
          description={pauseDescription}
          value={performance.pauseSevenTvInBackground}
          options={SEVENTV_PAUSE_OPTIONS}
          onChange={(pauseSevenTvInBackground) => updateSettings('performance', { pauseSevenTvInBackground })}
          disabled={!liveEmotes || performance.batterySaver}
        />
      </SettingsGroup>
    </SettingsSection>
  )
}

const BATTERY_SAVER_OPTIONS: SelectOption<SystemToggle>[] = [
  { value: 'system', label: 'Follow system', description: 'On while Android Battery Saver is on.' },
  { value: 'on', label: 'Always on' },
  { value: 'off', label: 'Off', description: 'Even when Android Battery Saver is on.' },
]

function BatterySaverSection() {
  const { config, updateSettings } = usePeepochat()
  const { batterySaver, system } = usePerformance()
  const setting = config.performance.batterySaver

  let description = 'Turns on with Android Battery Saver.'
  if (setting === 'system' && system.powerSave) description = 'On now, because Android Battery Saver is on.'
  else if (setting === 'on') description = 'On until you turn it off.'
  else if (setting === 'off') description = 'Stays off, even with Android Battery Saver on.'

  return (
    <SettingsSection
      title="Battery saver"
      description="Uses the lightest version of every option on this page. Keep screen on is turned off.">
      <SettingsGroup>
        <SettingsSelectRow
          icon="batterySaver"
          title="Battery saver mode"
          description={description}
          value={setting}
          options={BATTERY_SAVER_OPTIONS}
          onChange={(value) => updateSettings('performance', { batterySaver: value })}
        />
        {batterySaver ? <SettingsNote>{"Options below are set by battery saver while it's on."}</SettingsNote> : null}
      </SettingsGroup>
    </SettingsSection>
  )
}

const KEEP_SCREEN_ON_OPTIONS: SelectOption<KeepScreenOn>[] = [
  { value: 'off', label: 'Off', description: 'The screen turns off as usual.' },
  { value: 'chat', label: 'While chat is open' },
  { value: 'live', label: 'While the channel is live', description: 'Only when the channel you have open is live.' },
]

const REDUCE_MOTION_OPTIONS: SelectOption<SystemToggle>[] = [
  { value: 'system', label: 'Follow system', description: 'Matches Android\'s "Remove animations".' },
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' },
]

function ScreenSection() {
  const { config, updateSettings } = usePeepochat()
  const performance = usePerformance()
  const { batterySaver, system } = performance
  const reduceMotion = config.performance.reduceMotion

  const reduceMotionDescription =
    reduceMotion === 'system'
      ? `Turns off sheet, fade and highlight animations. Android's "Remove animations" is ${system.reduceMotion ? 'on' : 'off'}.`
      : 'Turns off sheet, fade and highlight animations.'

  return (
    <SettingsSection title="Screen">
      <SettingsGroup>
        <SettingsSelectRow
          icon="sun"
          title="Keep screen on"
          description="Only while Pocket is open with chat showing."
          value={performance.keepScreenOn}
          options={KEEP_SCREEN_ON_OPTIONS}
          onChange={(keepScreenOn) => updateSettings('performance', { keepScreenOn })}
          disabled={batterySaver}
        />
        <SettingsSelectRow
          icon="motion"
          title="Reduce motion"
          description={reduceMotionDescription}
          value={batterySaver ? 'on' : reduceMotion}
          options={REDUCE_MOTION_OPTIONS}
          onChange={(value) => updateSettings('performance', { reduceMotion: value })}
          disabled={batterySaver}
        />
      </SettingsGroup>
    </SettingsSection>
  )
}

const EMOTE_QUALITY_OPTIONS: SelectOption<EmoteQuality>[] = [
  { value: 'system', label: 'Follow system', description: 'Lower while Android Data Saver is on.' },
  { value: 'standard', label: 'Standard', description: 'Sharp on most phones.' },
  { value: 'low', label: 'Lower', description: 'Uses less memory and data. Emotes look softer.' },
]

const CHAT_UPDATE_SPEED_OPTIONS: SelectOption<ChatUpdateSpeed>[] = [
  { value: 'smooth', label: 'Smooth', description: 'New messages appear right away.' },
  { value: 'balanced', label: 'Balanced', description: 'Adds them about four times a second.' },
  { value: 'battery', label: 'Battery saver', description: 'Adds them twice a second. Easiest on busy chats.' },
]

function ChatSection() {
  const { config, updateSettings } = usePeepochat()
  const performance = usePerformance()
  const openPage = useOpenSettingsPage()
  const colors = useTheme()
  const { batterySaver, system } = performance
  const quality = config.performance.emoteQuality

  const qualityDescription =
    quality === 'system'
      ? `Android Data Saver is ${system.dataSaver ? 'on, so emotes load smaller' : 'off'}.`
      : 'Lower uses less memory and data.'

  return (
    <SettingsSection title="Chat" description="Lighter chat for older phones and busy channels.">
      <SettingsGroup>
        <SettingsSwitchRow
          icon="play"
          title="Animate emotes"
          description="Off shows the first frame of animated emotes, badges and GIFs."
          value={performance.animateEmotes}
          onValueChange={(animateEmotes) => updateSettings('performance', { animateEmotes })}
          disabled={batterySaver}
        />
        <SettingsSelectRow
          icon="image"
          title="Emote image quality"
          description={qualityDescription}
          value={batterySaver ? 'low' : quality}
          options={EMOTE_QUALITY_OPTIONS}
          onChange={(emoteQuality) => updateSettings('performance', { emoteQuality })}
          disabled={batterySaver}
        />
        <SettingsSelectRow
          icon="speed"
          title="Chat update speed"
          description="Slower adds messages in bigger batches, which uses less power."
          value={performance.chatUpdateSpeed}
          options={CHAT_UPDATE_SPEED_OPTIONS}
          onChange={(chatUpdateSpeed) => updateSettings('performance', { chatUpdateSpeed })}
          disabled={batterySaver}
        />
        <SettingsButtonRow
          icon="list"
          label="Max messages"
          description={`${config.chat.maxLiveMessagesPerChannel} per channel. Fewer uses less memory. Set on the Chat page.`}
          onPress={() => openPage('chat')}
          trailing={<Icon name="chevronRight" size={18} color={colors.textSecondary} />}
        />
      </SettingsGroup>
    </SettingsSection>
  )
}

export function PerformancePage() {
  return (
    <SettingsPage>
      <BatterySaverSection />
      <ScreenSection />
      <ChatSection />
      <BackgroundSection />
    </SettingsPage>
  )
}
