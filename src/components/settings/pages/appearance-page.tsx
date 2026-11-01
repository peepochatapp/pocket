import { useState } from 'react'
import { StyleSheet, Text, TextInput, View } from 'react-native'

import { formatTimestamp, useChatDisplay } from '@/components/chat/chat-display'
import { EmoteImage } from '@/components/chat/emote-image'
import {
  SettingsGroup,
  SettingsPage,
  SettingsSection,
  SettingsSegmented,
  SettingsSliderRow,
  SettingsSwitchRow,
  settingsStyles,
  SoonBadge,
  type SegmentOption,
} from '@/components/settings/settings-primitives'
import { Fonts, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useTheme } from '@/hooks/use-theme'
import {
  CHAT_EMOTE_SCALE_DEFAULT,
  CHAT_EMOTE_SCALE_MAX,
  CHAT_EMOTE_SCALE_MIN,
  CHAT_FONT_SIZE_MAX,
  CHAT_FONT_SIZE_MIN,
  type AppearanceConfig,
  type MessageTimestampFormat,
  type ThemePreference,
} from '@/lib/peepochat/config'
import { readableUsernameColor } from '@/lib/chat/username-color'
import { twitchEmoteUrl, type EmoteEntry } from '@/lib/emotes/emotes'

const THEME_OPTIONS: SegmentOption<ThemePreference>[] = [
  { value: 'system', label: 'System', icon: 'system' },
  { value: 'light', label: 'Light', icon: 'sun' },
  { value: 'dark', label: 'Dark', icon: 'moon' },
]

const COLOR_SCHEME_OPTIONS: SegmentOption<AppearanceConfig['colorScheme']>[] = [
  { value: 'system', label: 'System' },
  { value: 'default', label: 'Default' },
]

// Previews use 17:38, like Peepochat's picker.
const PREVIEW_TIME = new Date(2026, 0, 1, 17, 38).toISOString()
const TIMESTAMP_OPTIONS: SegmentOption<MessageTimestampFormat>[] = (
  ['24-hour', '12-hour', '12-hour-meridiem', 'none'] as const
).map((value) => ({ value, label: formatTimestamp(PREVIEW_TIME, value) ?? 'None' }))

const PREVIEW_EMOTE: EmoteEntry = {
  id: '25',
  code: 'Kappa',
  provider: 'twitch',
  url: twitchEmoteUrl('25'),
  aspect: 1,
}

function formatEmoteScale(value: number) {
  return `${Math.round((value / CHAT_EMOTE_SCALE_DEFAULT) * 100)}%`
}

/** A sample message drawn with the current typography settings. */
function TypographyPreview() {
  const colors = useTheme()
  const display = useChatDisplay()
  const timestamp = formatTimestamp(new Date().toISOString(), display.timestampFormat)
  return (
    <View style={[styles.preview, { backgroundColor: colors.chatBackground }]}>
      <Text style={{ fontSize: display.fontSize, color: colors.chatMessage, fontFamily: Fonts.regular }}>
        {timestamp ? (
          <Text style={{ fontSize: Math.max(9, display.fontSize - 3), color: colors.chatTimestamp }}>
            {timestamp}{' '}
          </Text>
        ) : null}
        <Text
          style={{
            color: readableUsernameColor('#B57BFF', 'rcwowo', colors.chatBackground),
            fontFamily: Fonts.semiBold,
          }}>
          rcwOwO
        </Text>
        <Text style={{ color: colors.chatColon }}>: </Text>
        Hello from Peepochat Pocket!{' '}
        <EmoteImage emote={PREVIEW_EMOTE} />
      </Text>
    </View>
  )
}

function FontFamilyRow() {
  const colors = useTheme()
  const { config, updateSettings } = usePeepochat()
  const [draft, setDraft] = useState(config.chat.fontFamily)

  return (
    <View style={styles.fontFamily}>
      <View style={styles.labelLine}>
        <Text style={[styles.label, { color: colors.text }]}>Font family</Text>
        <SoonBadge />
      </View>
      <TextInput
        value={draft}
        onChangeText={setDraft}
        onEndEditing={() => {
          const next = draft.trim()
          if (next !== config.chat.fontFamily) updateSettings('chat', { fontFamily: next })
        }}
        placeholder="App default"
        placeholderTextColor={colors.textSecondary}
        autoCapitalize="none"
        autoCorrect={false}
        style={[
          settingsStyles.input,
          { color: colors.text, borderColor: colors.inputBorder, backgroundColor: colors.chatBackground },
        ]}
      />
    </View>
  )
}

export function AppearancePage() {
  const { config, updateSettings } = usePeepochat()
  const { appearance, chat } = config
  const linked = chat.linkEmoteScaleToFontSize

  return (
    <SettingsPage>
      <SettingsSection title="Theme">
        <SettingsSegmented
          value={appearance.theme}
          options={THEME_OPTIONS}
          onChange={(theme) => updateSettings('appearance', { theme })}
        />
      </SettingsSection>

      <SettingsSection
        title="Color scheme"
        soon
        description="System picks up your wallpaper colors on supported Android devices.">
        <SettingsSegmented
          value={appearance.colorScheme}
          options={COLOR_SCHEME_OPTIONS}
          onChange={(colorScheme) => updateSettings('appearance', { colorScheme })}
        />
      </SettingsSection>

      <SettingsSection title="Timestamps">
        <SettingsSegmented
          value={chat.messageTimestampFormat}
          options={TIMESTAMP_OPTIONS}
          onChange={(messageTimestampFormat) => updateSettings('chat', { messageTimestampFormat })}
        />
      </SettingsSection>

      <SettingsSection title="Message list">
        <SettingsGroup>
          <SettingsSwitchRow
            title="Alternating row backgrounds"
            value={chat.alternatingRowBackgrounds}
            onValueChange={(alternatingRowBackgrounds) => updateSettings('chat', { alternatingRowBackgrounds })}
          />
          <SettingsSwitchRow
            title="Separators between messages"
            value={chat.messageSeparators}
            onValueChange={(messageSeparators) => updateSettings('chat', { messageSeparators })}
          />
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection title="Typography">
        <TypographyPreview />
        <SettingsGroup>
          <FontFamilyRow />
          <SettingsSliderRow
            title="Font size"
            value={chat.fontSizePx}
            min={CHAT_FONT_SIZE_MIN}
            max={CHAT_FONT_SIZE_MAX}
            format={(value) => `${value}px`}
            onChange={(fontSizePx) => updateSettings('chat', { fontSizePx })}
          />
          <SettingsSwitchRow
            title="Scale emotes with text"
            description="Emotes grow and shrink with the font size."
            value={linked}
            onValueChange={(linkEmoteScaleToFontSize) => updateSettings('chat', { linkEmoteScaleToFontSize })}
          />
          {linked ? null : (
            <SettingsSliderRow
              title="Emote scale"
              value={chat.emoteScale}
              min={CHAT_EMOTE_SCALE_MIN}
              max={CHAT_EMOTE_SCALE_MAX}
              format={formatEmoteScale}
              onChange={(emoteScale) => updateSettings('chat', { emoteScale })}
            />
          )}
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection title="Badges" description="Badges shown next to usernames in chat.">
        <SettingsGroup>
          <SettingsSwitchRow
            title="Twitch badges"
            value={chat.badges.twitchEnabled}
            onValueChange={(twitchEnabled) =>
              updateSettings('chat', (current) => ({ badges: { ...current.badges, twitchEnabled } }))
            }
          />
          <SettingsSwitchRow
            title="OwO+ badges"
            description="Awarded by subscribing to my Patreon."
            soon
            value={chat.badges.owoMemberEnabled}
            onValueChange={(owoMemberEnabled) =>
              updateSettings('chat', (current) => ({ badges: { ...current.badges, owoMemberEnabled } }))
            }
          />
        </SettingsGroup>
      </SettingsSection>
    </SettingsPage>
  )
}

const styles = StyleSheet.create({
  preview: {
    borderRadius: 14,
    paddingHorizontal: Spacing.three - 4,
    paddingVertical: Spacing.three - 4,
  },
  fontFamily: {
    gap: Spacing.two,
    paddingHorizontal: 18,
    paddingVertical: Spacing.three - 4,
  },
  labelLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  label: {
    fontSize: 15,
    fontFamily: Fonts.medium,
  },
})
