import { useMemo } from 'react'
import { StyleSheet, Text, View } from 'react-native'

import { formatTimestamp, useChatDisplay } from '@/components/chat/chat-display'
import { EmoteImage } from '@/components/chat/emote-image'
import {
  SettingsGroup,
  SettingsPage,
  SettingsSection,
  SettingsSegmented,
  SettingsSelectRow,
  SettingsSliderRow,
  SettingsSwitchRow,
  type SegmentOption,
  type SelectOption,
} from '@/components/settings/settings-primitives'
import { Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useTheme } from '@/hooks/use-theme'
import {
  CHAT_EMOTE_SCALE_DEFAULT,
  CHAT_EMOTE_SCALE_MAX,
  CHAT_EMOTE_SCALE_MIN,
  CHAT_FONT_SIZE_MAX,
  CHAT_FONT_SIZE_MIN,
  type MessageTimestampFormat,
  type ThemePreference,
} from '@/lib/peepochat/config'
import { usernameColor } from '@/lib/chat/username-color'
import { isDynamicColorAvailable } from '@/lib/theme/dynamic-colors'
import { twitchEmoteUrl, type EmoteEntry } from '@/lib/emotes/emotes'
import {
  chatFontStyles,
  chatFontValue,
  fontFamilyLabel,
  OUTFIT_FONTS,
  resolveChatFont,
  SYSTEM_FONT_VALUE,
} from '@/lib/fonts/chat-font'

import { getSystemFontFamilies } from '../../../../modules/system-fonts'

const THEME_OPTIONS: SegmentOption<ThemePreference>[] = [
  { value: 'system', label: 'System', icon: 'system' },
  { value: 'light', label: 'Light', icon: 'sun' },
  { value: 'dark', label: 'Dark', icon: 'moon' },
]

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

function TypographyPreview() {
  const colors = useTheme()
  const display = useChatDisplay()
  const timestamp = formatTimestamp(new Date().toISOString(), display.timestampFormat)
  return (
    <View style={[styles.preview, { backgroundColor: colors.chatBackground }]}>
      <Text
        style={[
          display.fonts.regular,
          {
            fontSize: display.fontSize,
            lineHeight: display.emoteLineHeight,
            color: colors.chatMessage,
          },
        ]}
      >
        {timestamp ? (
          <Text
            style={{ fontSize: Math.max(9, display.fontSize - 3), color: colors.chatTimestamp }}
          >
            {timestamp}{' '}
          </Text>
        ) : null}
        <Text
          style={[
            display.fonts.semiBold,
            {
              color: usernameColor(
                '#B57BFF',
                'rcwowo',
                colors.chatBackground,
                display.readableUsernames,
              ),
            },
          ]}
        >
          rcwOwO
        </Text>
        <Text style={{ color: colors.chatColon }}>: </Text>
        Hello from Peepochat Pocket! <EmoteImage emote={PREVIEW_EMOTE} />
      </Text>
    </View>
  )
}

function FontFamilyRow() {
  const { config, updateSettings } = usePeepochat()
  const saved = config.chat.fontFamily
  const resolved = resolveChatFont(saved)

  const options = useMemo<SelectOption<string>[]>(
    () => [
      { value: '', label: 'Outfit', description: 'Built in', labelStyle: OUTFIT_FONTS.medium },
      {
        value: SYSTEM_FONT_VALUE,
        label: 'System default',
        labelStyle: chatFontStyles({ kind: 'system' }).medium,
      },
      ...getSystemFontFamilies().map((family) => ({
        value: family,
        label: fontFamilyLabel(family),
        labelStyle: chatFontStyles({ kind: 'installed', family }).medium,
      })),
    ],
    [],
  )

  return (
    <SettingsSelectRow
      title="Font family"
      description={resolved ? undefined : 'Not installed on this device, so chat uses Outfit.'}
      value={resolved ? chatFontValue(resolved) : saved}
      options={options}
      onChange={(fontFamily) => updateSettings('chat', { fontFamily })}
    />
  )
}

export function AppearancePage() {
  const { config, updateSettings } = usePeepochat()
  const { appearance, chat } = config
  const linked = chat.linkEmoteScaleToFontSize
  const dynamicAvailable = isDynamicColorAvailable()

  return (
    <SettingsPage>
      <SettingsSection title="Theme">
        <SettingsSegmented
          value={appearance.theme}
          options={THEME_OPTIONS}
          onChange={(theme) => updateSettings('appearance', { theme })}
        />
      </SettingsSection>

      <SettingsSection title="Colors">
        <SettingsGroup>
          <SettingsSwitchRow
            title="Use device colors"
            description={
              dynamicAvailable
                ? 'Matches your device theme. Turn off to use the classic Peepochat theme.'
                : 'Needs Android 12 or newer.'
            }
            value={dynamicAvailable && appearance.dynamicColors}
            disabled={!dynamicAvailable}
            onValueChange={(dynamicColors) => updateSettings('appearance', { dynamicColors })}
          />
          <SettingsSwitchRow
            title="Readable username colors"
            description="Adjusts username colors that are hard to read against the chat background."
            value={appearance.readableUsernameColors}
            onValueChange={(readableUsernameColors) =>
              updateSettings('appearance', { readableUsernameColors })
            }
          />
        </SettingsGroup>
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
            onValueChange={(alternatingRowBackgrounds) =>
              updateSettings('chat', { alternatingRowBackgrounds })
            }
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
            onValueChange={(linkEmoteScaleToFontSize) =>
              updateSettings('chat', { linkEmoteScaleToFontSize })
            }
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
              updateSettings('chat', (current) => ({
                badges: { ...current.badges, twitchEnabled },
              }))
            }
          />
          <SettingsSwitchRow
            title="OwO+ badges"
            description="Awarded by subscribing to my Patreon."
            value={chat.badges.owoMemberEnabled}
            onValueChange={(owoMemberEnabled) =>
              updateSettings('chat', (current) => ({
                badges: { ...current.badges, owoMemberEnabled },
              }))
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
})
