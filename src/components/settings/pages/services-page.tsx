import {
  SettingsGroup,
  SettingsPage,
  SettingsSection,
  SettingsSwitchRow,
} from '@/components/settings/settings-primitives'
import { usePeepochat } from '@/context/peepochat-context'
import { EMOTE_PROVIDERS } from '@/lib/emotes/emote-details'
import type { ChatConfig } from '@/lib/peepochat/config'

type Provider = 'bttvEnabled' | 'ffzEnabled' | 'seventvEnabled'

const PROVIDERS: { key: Provider; title: string; icon: number }[] = [
  { key: 'bttvEnabled', title: 'BetterTTV', icon: EMOTE_PROVIDERS.bttv.icon },
  { key: 'ffzEnabled', title: 'FrankerFaceZ', icon: EMOTE_PROVIDERS.ffz.icon },
  { key: 'seventvEnabled', title: '7TV', icon: EMOTE_PROVIDERS['7tv'].icon },
]

export function ServicesPage() {
  const { config, updateSettings } = usePeepochat()
  const { emotes } = config.chat

  const setEmotes = (patch: Partial<ChatConfig['emotes']>) =>
    updateSettings('chat', (current) => ({ emotes: { ...current.emotes, ...patch } }))

  return (
    <SettingsPage>
      <SettingsSection title="Emote services" description="Third-party emotes shown in chat and the emote picker.">
        <SettingsGroup>
          {PROVIDERS.map((provider) => (
            <SettingsSwitchRow
              key={provider.key}
              image={provider.icon}
              title={provider.title}
              value={emotes[provider.key]}
              onValueChange={(enabled) => setEmotes({ [provider.key]: enabled })}
            />
          ))}
        </SettingsGroup>
      </SettingsSection>

      {emotes.seventvEnabled ? (
        <SettingsSection title="7TV">
          <SettingsGroup>
            <SettingsSwitchRow
              title="Show unlisted emotes"
              description="Show 7TV emotes that aren't approved for listing on 7tv.app yet."
              soon
              value={emotes.showUnlistedEmotes}
              onValueChange={(showUnlistedEmotes) => setEmotes({ showUnlistedEmotes })}
            />
            <SettingsSwitchRow
              title="Enable zero-width emotes"
              description="Stack zero-width emotes on the emote before them."
              value={emotes.zeroWidthEmotesEnabled}
              onValueChange={(zeroWidthEmotesEnabled) => setEmotes({ zeroWidthEmotesEnabled })}
            />
            <SettingsSwitchRow
              title="Real-time emote updates"
              description="Apply channel emote changes as they happen, without reloading."
              soon
              value={emotes.liveEmoteUpdatesEnabled}
              onValueChange={(liveEmoteUpdatesEnabled) => setEmotes({ liveEmoteUpdatesEnabled })}
            />
          </SettingsGroup>
        </SettingsSection>
      ) : null}
    </SettingsPage>
  )
}
