import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'

import { SettingsGroup, SettingsSwitchRow } from '@/components/settings/settings-primitives'
import { Sheet } from '@/components/ui/sheet'
import { Fonts, Radius, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useChatMeta } from '@/hooks/chat/use-chat'
import { useTheme } from '@/hooks/use-theme'
import { chatStore } from '@/lib/chat/chat-store'
import { COMMAND_SCOPES, missingScopeMessage } from '@/lib/chat/commands/run'
import { hasScope } from '@/lib/chat/moderation'
import {
  CHAT_MODE_ROWS,
  DEFAULT_CHAT_MODES,
  DEFAULT_FOLLOWERS_ONLY_MINUTES,
  DEFAULT_SLOW_MODE_SECONDS,
  FOLLOWERS_ONLY_DURATIONS,
  formatFollowersDuration,
  formatSlowDuration,
  SLOW_MODE_DURATIONS,
  type ChatModeKey,
  type ChatModes,
} from '@/lib/chat/room-modes'
import { updateTwitchChatSettings, type ChatSettingsPatch } from '@/lib/twitch/twitch-api'

type Props = {
  visible: boolean
  onClose: () => void
  channelLogin: string
  canManage: boolean
}

/** Toggles a channel's chat modes, like Peepochat's sword menu. */
export function ChatModesSheet({ visible, onClose, channelLogin, canManage }: Props) {
  const colors = useTheme()
  const { account } = usePeepochat()
  const modes = useChatMeta().modes[channelLogin] ?? null
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Shown until Twitch's ROOMSTATE confirms the change, so switches don't flick back.
  const [optimistic, setOptimistic] = useState<{ base: ChatModes | null; patch: Partial<ChatModes> } | null>(null)
  const [preferredFollowers, setPreferredFollowers] = useState<number>(DEFAULT_FOLLOWERS_ONLY_MINUTES)
  const [preferredSlow, setPreferredSlow] = useState<number>(DEFAULT_SLOW_MODE_SECONDS)

  if (optimistic && optimistic.base !== modes) setOptimistic(null)
  const shown: ChatModes = { ...(modes ?? DEFAULT_CHAT_MODES), ...optimistic?.patch }
  const followersDuration = shown.followersOnly ? shown.followersOnlyMinutes : preferredFollowers
  const slowDuration = shown.slowMode ? shown.slowModeSeconds || DEFAULT_SLOW_MODE_SECONDS : preferredSlow
  const disabled = !canManage || busy || modes === null

  const apply = async (settings: ChatSettingsPatch, patch: Partial<ChatModes>) => {
    const broadcasterId = chatStore.getRoomId(channelLogin)
    if (!account || !broadcasterId) {
      setError('Channel is still connecting.')
      return
    }
    if (!hasScope(account, COMMAND_SCOPES.chatSettings)) {
      setError(missingScopeMessage(COMMAND_SCOPES.chatSettings))
      return
    }
    setError(null)
    setBusy(true)
    setOptimistic({ base: modes, patch })
    try {
      await updateTwitchChatSettings({
        broadcasterId,
        moderatorId: account.id,
        accessToken: account.accessToken,
        clientId: account.clientId,
        settings,
      })
    } catch (caught) {
      setOptimistic(null)
      setError(caught instanceof Error ? caught.message : 'Could not update chat settings.')
    } finally {
      setBusy(false)
    }
  }

  const toggle = (key: ChatModeKey, enabled: boolean) => {
    switch (key) {
      case 'emoteOnly':
        return apply({ emoteMode: enabled }, { emoteOnly: enabled })
      case 'subscribersOnly':
        return apply({ subscriberMode: enabled }, { subscribersOnly: enabled })
      case 'uniqueMode':
        return apply({ uniqueChatMode: enabled }, { uniqueMode: enabled })
      case 'followersOnly':
        return apply(
          enabled ? { followerMode: true, followerModeDuration: followersDuration } : { followerMode: false },
          { followersOnly: enabled, followersOnlyMinutes: enabled ? followersDuration : 0 }
        )
      case 'slowMode':
        return apply(
          enabled ? { slowMode: true, slowModeWaitTime: slowDuration } : { slowMode: false },
          { slowMode: enabled, slowModeSeconds: enabled ? slowDuration : 0 }
        )
    }
  }

  const pickFollowers = (minutes: number) => {
    setPreferredFollowers(minutes)
    if (shown.followersOnly) {
      void apply({ followerMode: true, followerModeDuration: minutes }, { followersOnlyMinutes: minutes })
    }
  }

  const pickSlow = (seconds: number) => {
    setPreferredSlow(seconds)
    if (shown.slowMode) void apply({ slowMode: true, slowModeWaitTime: seconds }, { slowModeSeconds: seconds })
  }

  return (
    <Sheet visible={visible} onClose={onClose}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.text }]}>Chat modes</Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          {modes === null
            ? 'Waiting for the channel to connect…'
            : canManage
              ? `#${channelLogin}`
              : 'Only the broadcaster and moderators can change these.'}
        </Text>
      </View>
      <View style={styles.body}>
        <SettingsGroup>
          {CHAT_MODE_ROWS.map((row) => (
            <View key={row.key}>
              <SettingsSwitchRow
                title={row.label}
                description={row.description}
                value={shown[row.key]}
                disabled={disabled}
                onValueChange={(value) => void toggle(row.key, value)}
              />
              {row.key === 'followersOnly' ? (
                <DurationPicker
                  options={FOLLOWERS_ONLY_DURATIONS}
                  value={followersDuration}
                  format={formatFollowersDuration}
                  disabled={disabled}
                  onPick={pickFollowers}
                />
              ) : row.key === 'slowMode' ? (
                <DurationPicker
                  options={SLOW_MODE_DURATIONS}
                  value={slowDuration}
                  format={formatSlowDuration}
                  disabled={disabled}
                  onPick={pickSlow}
                />
              ) : null}
            </View>
          ))}
        </SettingsGroup>
        {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}
      </View>
    </Sheet>
  )
}

function DurationPicker({
  options,
  value,
  format,
  disabled,
  onPick,
}: {
  options: readonly number[]
  value: number
  format: (value: number) => string
  disabled: boolean
  onPick: (value: number) => void
}) {
  const colors = useTheme()
  // The channel may already use a length that isn't one of the presets.
  const values = options.includes(value) ? options : [value, ...options]
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.durations}
      style={disabled && styles.disabled}>
      {values.map((option) => {
        const selected = option === value
        return (
          <Pressable
            key={option}
            disabled={disabled}
            onPress={() => onPick(option)}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled }}
            style={({ pressed }) => [
              styles.duration,
              {
                borderColor: selected ? colors.primary : colors.cardBorder,
                backgroundColor: selected ? colors.primary : pressed ? colors.backgroundElement : 'transparent',
              },
            ]}>
            <Text style={[styles.durationText, { color: selected ? colors.primaryForeground : colors.text }]}>
              {format(option)}
            </Text>
          </Pressable>
        )
      })}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: Spacing.four - 4,
    paddingBottom: Spacing.three - 4,
    gap: 2,
  },
  title: {
    fontSize: 17,
    fontFamily: Fonts.bold,
  },
  subtitle: {
    fontSize: 13,
    fontFamily: Fonts.regular,
  },
  body: {
    paddingHorizontal: Spacing.three,
    gap: Spacing.two,
  },
  durations: {
    gap: Spacing.two,
    paddingHorizontal: 18,
    paddingBottom: Spacing.three - 2,
  },
  duration: {
    height: 32,
    paddingHorizontal: Spacing.three - 4,
    borderRadius: Radius.md,
    borderWidth: 1,
    justifyContent: 'center',
  },
  durationText: {
    fontSize: 13,
    fontFamily: Fonts.medium,
  },
  disabled: {
    opacity: 0.5,
  },
  error: {
    fontSize: 13,
    fontFamily: Fonts.regular,
    paddingHorizontal: Spacing.one,
  },
})
