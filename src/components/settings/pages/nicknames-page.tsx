import { useState } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'

import {
  SettingsGroup,
  SettingsNote,
  SettingsPage,
  SettingsSection,
  settingsStyles,
} from '@/components/settings/settings-primitives'
import { Icon } from '@/components/ui/icon'
import { Fonts, PressedOpacity, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useTheme } from '@/hooks/use-theme'
import {
  isValidNickname,
  isValidTwitchLogin,
  NICKNAME_MAX_LENGTH,
  type NicknameEntry,
} from '@/lib/peepochat/config'

function validate(entries: NicknameEntry[], login: string, nickname: string): string | null {
  if (!isValidTwitchLogin(login)) return 'Usernames are 3–25 letters, numbers, or underscores.'
  if (!isValidNickname(nickname)) {
    return `Nicknames are 1–${NICKNAME_MAX_LENGTH} letters, numbers, or underscores.`
  }
  const taken = entries.find(
    (entry) => entry.login !== login && entry.nickname.toLowerCase() === nickname.toLowerCase(),
  )
  return taken ? `"${taken.nickname}" is already the nickname of @${taken.login}.` : null
}

function NicknameRow({
  entry,
  entries,
  onRename,
  onRemove,
}: {
  entry: NicknameEntry
  entries: NicknameEntry[]
  onRename: (nickname: string) => void
  onRemove: () => void
}) {
  const colors = useTheme()
  const [draft, setDraft] = useState(entry.nickname)
  const [error, setError] = useState<string | null>(null)

  const commit = () => {
    const nickname = draft.trim()
    if (nickname === entry.nickname) {
      setDraft(entry.nickname)
      setError(null)
      return
    }
    const problem = validate(entries, entry.login, nickname)
    if (problem) {
      setError(problem)
      setDraft(entry.nickname)
      return
    }
    setError(null)
    onRename(nickname)
  }

  return (
    <View>
      <View style={styles.entry}>
        <View style={styles.entryText}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            onEndEditing={commit}
            maxLength={NICKNAME_MAX_LENGTH}
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel={`Nickname for @${entry.login}`}
            style={[styles.nickname, { color: colors.text }]}
          />
          <Text style={[styles.login, { color: colors.textSecondary }]} numberOfLines={1}>
            @{entry.login}
          </Text>
        </View>
        <Pressable
          onPress={onRemove}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Remove nickname ${entry.nickname}`}
          style={({ pressed }) => [
            settingsStyles.iconButton,
            pressed && { opacity: PressedOpacity.icon },
          ]}
        >
          <Icon name="delete" size={18} color={colors.textSecondary} />
        </Pressable>
      </View>
      {error ? (
        <Text style={[settingsStyles.error, { color: colors.destructive }]}>{error}</Text>
      ) : null}
    </View>
  )
}

export function NicknamesPage() {
  const colors = useTheme()
  const { config, updateSettings } = usePeepochat()
  const entries = config.nicknames.entries
  const [login, setLogin] = useState('')
  const [nickname, setNickname] = useState('')
  const [error, setError] = useState<string | null>(null)
  const canAdd = Boolean(login.trim() && nickname.trim())

  const setEntries = (update: (entries: NicknameEntry[]) => NicknameEntry[]) =>
    updateSettings('nicknames', (current) => ({ entries: update(current.entries) }))

  const add = () => {
    const nextLogin = login.trim().replace(/^@/, '').toLowerCase()
    const nextNickname = nickname.trim()
    if (!nextLogin || !nextNickname) return
    const problem = validate(entries, nextLogin, nextNickname)
    if (problem) {
      setError(problem)
      return
    }
    setEntries((current) => [
      ...current.filter((entry) => entry.login !== nextLogin),
      { login: nextLogin, nickname: nextNickname },
    ])
    setLogin('')
    setNickname('')
    setError(null)
  }

  const inputStyle = [
    settingsStyles.input,
    { color: colors.text, borderColor: colors.inputBorder, backgroundColor: colors.chatBackground },
  ]

  return (
    <SettingsPage>
      <SettingsSection description="Give users nicknames that only you see. Everyone else still sees their Twitch name.">
        <SettingsGroup>
          <View>
            <View style={settingsStyles.inputRow}>
              <TextInput
                value={login}
                onChangeText={(text) => {
                  setLogin(text)
                  setError(null)
                }}
                placeholder="Username"
                placeholderTextColor={colors.textSecondary}
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={26}
                style={inputStyle}
              />
              <TextInput
                value={nickname}
                onChangeText={(text) => {
                  setNickname(text)
                  setError(null)
                }}
                onSubmitEditing={add}
                placeholder="Nickname"
                placeholderTextColor={colors.textSecondary}
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={NICKNAME_MAX_LENGTH}
                returnKeyType="done"
                style={inputStyle}
              />
              <Pressable
                onPress={add}
                disabled={!canAdd}
                accessibilityRole="button"
                style={({ pressed }) => [
                  settingsStyles.smallButton,
                  { backgroundColor: colors.primary },
                  pressed && { opacity: PressedOpacity.filled },
                  !canAdd && styles.muted,
                ]}
              >
                <Text style={[settingsStyles.smallButtonText, { color: colors.primaryForeground }]}>
                  Add
                </Text>
              </Pressable>
            </View>
            {error ? (
              <Text style={[settingsStyles.error, { color: colors.destructive }]}>{error}</Text>
            ) : null}
          </View>
          {entries.length === 0 ? (
            <SettingsNote>No nicknames yet.</SettingsNote>
          ) : (
            entries.map((entry) => (
              <NicknameRow
                key={`${entry.login}:${entry.nickname}`}
                entry={entry}
                entries={entries}
                onRename={(next) =>
                  setEntries((current) =>
                    current.map((item) =>
                      item.login === entry.login ? { ...item, nickname: next } : item,
                    ),
                  )
                }
                onRemove={() =>
                  setEntries((current) => current.filter((item) => item.login !== entry.login))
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
  entry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingLeft: 18,
    paddingRight: Spacing.two,
    minHeight: 56,
  },
  entryText: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  nickname: {
    flexShrink: 1,
    minWidth: 40,
    fontSize: 15,
    fontFamily: Fonts.semiBold,
    paddingVertical: Spacing.two,
  },
  login: {
    flexShrink: 1,
    fontSize: 13,
    fontFamily: Fonts.regular,
  },
  muted: {
    opacity: 0.5,
  },
})
