import { useState } from 'react'
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native'

import {
  SettingsGroup,
  SettingsNote,
  SettingsPage,
  SettingsSection,
  SettingsSwitchRow,
  settingsStyles,
} from '@/components/settings/settings-primitives'
import { Icon } from '@/components/ui/icon'
import { Fonts, PressedOpacity, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useTheme } from '@/hooks/use-theme'
import { createPingRuleId, type PingRule } from '@/lib/peepochat/config'

function isValidPattern(pattern: string) {
  try {
    new RegExp(pattern, 'i')
    return true
  } catch {
    return false
  }
}

function PingRuleRow({
  rule,
  onChange,
  onRemove,
}: {
  rule: PingRule
  onChange: (patch: Partial<PingRule>) => void
  onRemove: () => void
}) {
  const colors = useTheme()
  const [draft, setDraft] = useState(rule.pattern)
  const valid = isValidPattern(rule.pattern)

  const commit = () => {
    const pattern = draft.trim()
    if (!pattern) {
      setDraft(rule.pattern)
      return
    }
    if (pattern !== rule.pattern) onChange({ pattern })
  }

  return (
    <View>
      <View style={styles.rule}>
        <Switch
          value={rule.enabled}
          onValueChange={(enabled) => onChange({ enabled })}
          trackColor={{ false: colors.backgroundSelected, true: colors.primary }}
          thumbColor={rule.enabled ? colors.primaryForeground : colors.textSecondary}
          accessibilityLabel={`Ping on ${rule.pattern}`}
        />
        <TextInput
          value={draft}
          onChangeText={setDraft}
          onEndEditing={commit}
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel={`Edit ping ${rule.pattern}`}
          style={[styles.pattern, { color: colors.text }, !rule.enabled && styles.muted]}
        />
        <Pressable
          onPress={() => onChange({ notify: !rule.notify })}
          hitSlop={6}
          accessibilityRole="switch"
          accessibilityState={{ checked: rule.notify }}
          accessibilityLabel={`Notify when ${rule.pattern} matches`}
          style={({ pressed }) => [
            settingsStyles.iconButton,
            rule.notify && { backgroundColor: colors.backgroundSelected },
            pressed && { opacity: PressedOpacity.icon },
          ]}
        >
          <Icon
            name={rule.notify ? 'bellBadge' : 'bell'}
            size={18}
            color={rule.notify ? colors.text : colors.textSecondary}
          />
        </Pressable>
        <Pressable
          onPress={onRemove}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Remove ping ${rule.pattern}`}
          style={({ pressed }) => [
            settingsStyles.iconButton,
            pressed && { opacity: PressedOpacity.icon },
          ]}
        >
          <Icon name="delete" size={18} color={colors.textSecondary} />
        </Pressable>
      </View>
      {valid ? null : (
        <Text style={[settingsStyles.error, { color: colors.destructive }]}>
          This isn&apos;t a valid pattern, so it won&apos;t match anything.
        </Text>
      )}
    </View>
  )
}

export function PingsPage() {
  const colors = useTheme()
  const { config, account, updateSettings } = usePeepochat()
  const { highlights } = config
  const [newPattern, setNewPattern] = useState('')
  const login = account?.login ?? null

  const updateRules = (update: (rules: PingRule[]) => PingRule[]) =>
    updateSettings('highlights', (current) => ({ pings: update(current.pings) }))

  const addRule = () => {
    const pattern = newPattern.trim()
    if (!pattern) return
    updateRules((rules) => [
      ...rules,
      { id: createPingRuleId(), pattern, enabled: true, notify: true },
    ])
    setNewPattern('')
  }

  return (
    <SettingsPage>
      <SettingsSection
        title="Pings"
        description="Messages that ping you count toward a channel's mention badge."
      >
        <SettingsGroup>
          <SettingsSwitchRow
            title="Ping on username mention"
            description={
              login
                ? `Ping when a message mentions @${login} or ${login}.`
                : 'Sign in to ping on mentions.'
            }
            disabled={!login}
            value={highlights.pingOnUsernameMention}
            onValueChange={(pingOnUsernameMention) =>
              updateSettings('highlights', { pingOnUsernameMention })
            }
          />
          <SettingsSwitchRow
            title="Highlight pinged messages"
            value={highlights.highlightPingedMessages}
            onValueChange={(highlightPingedMessages) =>
              updateSettings('highlights', { highlightPingedMessages })
            }
          />
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection
        title="Custom pings"
        description="Keywords or regular expressions that ping you. Matching ignores case. The bell marks pings that should notify you once notifications arrive."
      >
        <SettingsGroup>
          <View style={settingsStyles.inputRow}>
            <TextInput
              value={newPattern}
              onChangeText={setNewPattern}
              onSubmitEditing={addRule}
              placeholder="Keyword or RegEx"
              placeholderTextColor={colors.textSecondary}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="done"
              style={[
                settingsStyles.input,
                {
                  color: colors.text,
                  borderColor: colors.inputBorder,
                  backgroundColor: colors.chatBackground,
                },
              ]}
            />
            <Pressable
              onPress={addRule}
              disabled={!newPattern.trim()}
              accessibilityRole="button"
              style={({ pressed }) => [
                settingsStyles.smallButton,
                { backgroundColor: colors.primary },
                pressed && { opacity: PressedOpacity.filled },
                !newPattern.trim() && styles.muted,
              ]}
            >
              <Text style={[settingsStyles.smallButtonText, { color: colors.primaryForeground }]}>
                Add
              </Text>
            </Pressable>
          </View>
          {highlights.pings.length === 0 ? (
            <SettingsNote>No custom pings yet.</SettingsNote>
          ) : (
            highlights.pings.map((rule) => (
              <PingRuleRow
                key={rule.id}
                rule={rule}
                onChange={(patch) =>
                  updateRules((rules) =>
                    rules.map((entry) => (entry.id === rule.id ? { ...entry, ...patch } : entry)),
                  )
                }
                onRemove={() =>
                  updateRules((rules) => rules.filter((entry) => entry.id !== rule.id))
                }
              />
            ))
          )}
        </SettingsGroup>
      </SettingsSection>
    </SettingsPage>
  )
}

const styles = StyleSheet.create({
  rule: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingLeft: Spacing.three - 4,
    paddingRight: Spacing.two,
    paddingVertical: Spacing.one,
    minHeight: 52,
  },
  pattern: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    fontFamily: Fonts.medium,
    paddingVertical: Spacing.two,
  },
  muted: {
    opacity: 0.5,
  },
})
