import { useEffect, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'

import { Fonts, Radius, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useTheme } from '@/hooks/use-theme'
import { fetchTwitchUsersByLogin } from '@/lib/twitch/twitch-api'
import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'

type Props = {
  visible: boolean
  onClose: () => void
  onAdded?: () => void
}

export function AddChannelModal({ visible, onClose, onAdded }: Props) {
  const colors = useTheme()
  const { account, addChannel } = usePeepochat()
  const [draft, setDraft] = useState('')
  const [isAdding, setIsAdding] = useState(false)

  useEffect(() => {
    if (!visible) {
      setDraft('')
      setIsAdding(false)
    }
  }, [visible])

  const handleAdd = async () => {
    const login = normalizeChannelLogin(draft)
    if (!login || !account) return

    setIsAdding(true)
    try {
      const users = await fetchTwitchUsersByLogin(
        [login],
        account.accessToken,
        account.clientId
      )
      const user = users[0]
      if (!user) {
        Alert.alert('Channel not found', `No Twitch user named "${login}".`)
        return
      }

      addChannel({
        login: user.login,
        displayName: user.displayName,
        profileImageUrl: user.profileImageUrl,
      })
      onAdded?.()
      onClose()
    } catch (err) {
      Alert.alert(
        'Could not add channel',
        err instanceof Error ? err.message : 'Unknown error'
      )
    } finally {
      setIsAdding(false)
    }
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          style={[
            styles.card,
            {
              backgroundColor: colors.background,
              borderColor: colors.border,
            },
          ]}
          onPress={(event) => event.stopPropagation()}>
          <Text style={[styles.title, { color: colors.text }]}>Add channel</Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            Enter a Twitch login to follow in Peepochat.
          </Text>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
            placeholder="channel login"
            placeholderTextColor={colors.textSecondary}
            style={[
              styles.input,
              {
                color: colors.text,
                borderColor: colors.border,
                backgroundColor: colors.backgroundElement,
              },
            ]}
            onSubmitEditing={() => {
              void handleAdd()
            }}
          />
          <View style={styles.actions}>
            <Pressable
              onPress={onClose}
              style={({ pressed }) => [
                styles.button,
                styles.secondaryButton,
                {
                  borderColor: colors.border,
                  opacity: pressed ? 0.75 : 1,
                },
              ]}>
              <Text style={[styles.buttonLabel, { color: colors.text }]}>
                Cancel
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                void handleAdd()
              }}
              disabled={isAdding || !draft.trim()}
              style={({ pressed }) => [
                styles.button,
                {
                  backgroundColor: colors.primary,
                  opacity: pressed || isAdding || !draft.trim() ? 0.7 : 1,
                },
              ]}>
              {isAdding ? (
                <ActivityIndicator color={colors.primaryForeground} />
              ) : (
                <Text
                  style={[
                    styles.buttonLabel,
                    { color: colors.primaryForeground },
                  ]}>
                  Add
                </Text>
              )}
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
  },
  card: {
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.four,
    gap: Spacing.two,
  },
  title: {
    fontSize: 18,
    fontFamily: Fonts.bold,
  },
  subtitle: {
    fontSize: 13,
    fontFamily: Fonts.regular,
    marginBottom: Spacing.one,
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
    fontSize: 15,
    fontFamily: Fonts.regular,
  },
  actions: {
    flexDirection: 'row',
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  button: {
    flex: 1,
    minHeight: 42,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButton: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  buttonLabel: {
    fontFamily: Fonts.bold,
    fontSize: 14,
  },
})
