import { Image } from 'expo-image'
import { useState } from 'react'
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Radius, Spacing, Fonts } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useTheme } from '@/hooks/use-theme'
import { fetchTwitchUsersByLogin } from '@/lib/twitch/twitch-api'
import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'

type Props = {
  onClose?: () => void
  onSignOut: () => void
}

export function ChannelDrawerContent({ onClose, onSignOut }: Props) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const {
    account,
    channels,
    activeChannelLogin,
    addChannel,
    removeChannel,
    setActiveChannel,
  } = usePeepochat()

  const [draft, setDraft] = useState('')
  const [isAdding, setIsAdding] = useState(false)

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
      setDraft('')
      onClose?.()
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
    <View
      style={[
        styles.root,
        {
          backgroundColor: colors.sidebar,
          paddingTop: insets.top + Spacing.two,
          paddingBottom: insets.bottom + Spacing.three,
        },
      ]}>
      <View style={styles.brandBlock}>
        <Text style={[styles.brand, { color: colors.primary }]}>Peepochat</Text>
        <Text style={[styles.brandSub, { color: colors.textSecondary }]}>
          Pocket
        </Text>
      </View>

      {account ? (
        <View style={[styles.accountRow, { borderColor: colors.border }]}>
          <Image
            source={{ uri: account.profileImageUrl }}
            style={styles.accountAvatar}
          />
          <View style={styles.accountMeta}>
            <Text style={[styles.accountName, { color: colors.text }]} numberOfLines={1}>
              {account.displayName}
            </Text>
            <Text style={[styles.accountLogin, { color: colors.textSecondary }]}>
              @{account.login}
            </Text>
          </View>
        </View>
      ) : null}

      <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
        Channels
      </Text>

      <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
        {channels.length === 0 ? (
          <Text style={[styles.empty, { color: colors.textSecondary }]}>
            No channels yet. Add one below.
          </Text>
        ) : (
          channels.map((channel) => {
            const active = channel.login === activeChannelLogin
            return (
              <Pressable
                key={channel.login}
                onPress={() => {
                  setActiveChannel(channel.login)
                  onClose?.()
                }}
                onLongPress={() => {
                  Alert.alert(
                    `Remove ${channel.displayName || channel.login}?`,
                    'You can add it again later.',
                    [
                      { text: 'Cancel', style: 'cancel' },
                      {
                        text: 'Remove',
                        style: 'destructive',
                        onPress: () => removeChannel(channel.login),
                      },
                    ]
                  )
                }}
                style={({ pressed }) => [
                  styles.channelRow,
                  {
                    backgroundColor: active
                      ? colors.backgroundSelected
                      : pressed
                        ? colors.backgroundElement
                        : 'transparent',
                  },
                ]}>
                <Image
                  source={{
                    uri:
                      channel.profileImageUrl ||
                      'https://static-cdn.jtvnw.net/user-default-pictures-uv/294c98b6-e7ac-11e9-8b5c-784f43822e80-profile_image-70x70.png',
                  }}
                  style={styles.channelAvatar}
                />
                <View style={styles.channelMeta}>
                  <Text
                    style={[styles.channelName, { color: colors.sidebarText }]}
                    numberOfLines={1}>
                    {channel.displayName || channel.login}
                  </Text>
                </View>
              </Pressable>
            )
          })
        )}
      </ScrollView>

      <View style={styles.addBlock}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="Add channel login"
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
        <Pressable
          onPress={() => {
            void handleAdd()
          }}
          disabled={isAdding || !draft.trim()}
          style={({ pressed }) => [
            styles.addButton,
            {
              backgroundColor: colors.primary,
              opacity: pressed || isAdding || !draft.trim() ? 0.7 : 1,
            },
          ]}>
          <Text style={[styles.addLabel, { color: colors.primaryForeground }]}>
            {isAdding ? 'Adding…' : 'Add'}
          </Text>
        </Pressable>
      </View>

      <Pressable onPress={onSignOut} style={styles.signOut}>
        <Text style={[styles.signOutLabel, { color: colors.destructive }]}>
          Sign out
        </Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    paddingHorizontal: Spacing.three,
  },
  brandBlock: {
    marginBottom: Spacing.three,
  },
  brand: {
    fontSize: 28,
    fontFamily: Fonts.extraBold,
    letterSpacing: -0.5,
  },
  brandSub: {
    fontSize: 14,
    fontFamily: Fonts.semiBold,
    marginTop: 2,
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingBottom: Spacing.three,
    marginBottom: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  accountAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  accountMeta: {
    flex: 1,
  },
  accountName: {
    fontSize: 15,
    fontFamily: Fonts.bold,
  },
  accountLogin: {
    fontSize: 12,
    fontFamily: Fonts.regular,
  },
  sectionLabel: {
    fontSize: 12,
    fontFamily: Fonts.bold,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: Spacing.two,
  },
  list: {
    flex: 1,
  },
  listContent: {
    gap: Spacing.one,
    paddingBottom: Spacing.three,
  },
  empty: {
    fontSize: 13,
    paddingVertical: Spacing.two,
    fontFamily: Fonts.regular,
  },
  channelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.two,
  },
  channelAvatar: {
    width: 36,
    height: 36,
    borderRadius: Radius.xl,
  },
  channelMeta: {
    flex: 1,
  },
  channelName: {
    fontSize: 15,
    fontFamily: Fonts.semiBold,
  },
  addBlock: {
    flexDirection: 'row',
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  input: {
    flex: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.two + 2,
    paddingVertical: Spacing.two,
    fontSize: 14,
    fontFamily: Fonts.regular,
  },
  addButton: {
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.three,
    justifyContent: 'center',
  },
  addLabel: {
    fontFamily: Fonts.bold,
    fontSize: 14,
  },
  signOut: {
    marginTop: Spacing.three,
    alignItems: 'center',
    paddingVertical: Spacing.two,
  },
  signOutLabel: {
    fontFamily: Fonts.semiBold,
    fontSize: 14,
  },
})
