import { useState } from 'react'

import {
  SettingsGroup,
  SettingsPage,
  SettingsSection,
  SettingsSelectRow,
  type SelectOption,
} from '@/components/settings/settings-primitives'
import { usePeepochat } from '@/context/peepochat-context'
import type { PlayerBackgroundBehavior } from '@/lib/peepochat/config'
import { isPictureInPictureSupported } from '@/lib/player/stream-window'

const BACKGROUND_OPTIONS: SelectOption<PlayerBackgroundBehavior>[] = [
  {
    value: 'pip',
    label: 'Picture-in-picture',
    description: 'Keep watching in a small window over other apps.',
  },
  {
    value: 'audio',
    label: 'Keep playing audio',
    description:
      'The video hides, but you can still hear the stream. Android may stop it after a while unless Pocket stays connected in the background.',
  },
  { value: 'pause', label: 'Pause', description: 'Resumes when you come back to Pocket.' },
]

export function PlayerPage() {
  const { config, updateSettings } = usePeepochat()
  const [pipSupported] = useState(isPictureInPictureSupported)
  const options = pipSupported
    ? BACKGROUND_OPTIONS
    : BACKGROUND_OPTIONS.filter((option) => option.value !== 'pip')
  const value =
    !pipSupported && config.player.backgroundBehavior === 'pip'
      ? 'pause'
      : config.player.backgroundBehavior

  return (
    <SettingsPage>
      <SettingsSection
        title="Stream player"
        description="Watch a stream from a channel's menu. The player stays above chat while you switch channels, until you close it."
      >
        <SettingsGroup>
          <SettingsSelectRow
            icon="pip"
            title="When you leave Pocket"
            description={
              pipSupported
                ? 'What the player does when you go home or switch apps.'
                : "This device doesn't support picture-in-picture, so the player pauses unless you keep the audio playing."
            }
            value={value}
            options={options}
            onChange={(backgroundBehavior) => updateSettings('player', { backgroundBehavior })}
          />
        </SettingsGroup>
      </SettingsSection>
    </SettingsPage>
  )
}
