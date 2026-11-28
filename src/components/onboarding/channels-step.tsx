import { useMemo, useState } from 'react'
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'

import { ChannelAvatar } from '@/components/chrome/channel-avatar'
import { formatViewers } from '@/components/chrome/top-bar'
import {
  PrimaryButton,
  StepLayout,
  TrayNote,
  type StepDirection,
} from '@/components/onboarding/onboarding-parts'
import { LoadingIndicator } from '@/components/ui/loading-indicator'
import { Icon } from '@/components/ui/icon'
import { Fonts, Radius, Spacing } from '@/constants/theme'
import { useFollowedChannels, type FollowedChannelRow } from '@/hooks/twitch/use-followed-channels'
import { useTheme } from '@/hooks/use-theme'
import { toggleHaptic } from '@/lib/ui/haptics'
import type { TwitchAccount, TwitchChannel } from '@/lib/peepochat/config'
import { fetchTwitchUsersByLogin } from '@/lib/twitch/twitch-api'
import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'

type Item =
  { kind: 'channel'; channel: FollowedChannelRow; own: boolean } | { kind: 'add'; login: string }

function toChannel(
  row: Pick<FollowedChannelRow, 'login' | 'displayName' | 'profileImageUrl'>,
): TwitchChannel {
  return {
    login: row.login,
    displayName: row.displayName,
    profileImageUrl: row.profileImageUrl ?? undefined,
  }
}

function ownRow(account: TwitchAccount): FollowedChannelRow {
  return {
    login: account.login,
    displayName: account.displayName || account.login,
    profileImageUrl: account.profileImageUrl ?? null,
    live: null,
  }
}

function describeSelection(selected: TwitchChannel[]) {
  const names = selected.map((channel) => channel.displayName || channel.login)
  if (names.length <= 2) return names.join(' and ')
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`
}

function CheckCircle({ checked }: { checked: boolean }) {
  const colors = useTheme()
  return (
    <View
      style={[
        styles.check,
        checked
          ? { backgroundColor: colors.chatLink, borderColor: colors.chatLink }
          : { borderColor: colors.inputBorder },
      ]}
    >
      {checked ? <Icon name="check" size={16} color={colors.chatBackground} /> : null}
    </View>
  )
}

export function ChannelsStep({
  direction,
  account,
  onFinish,
}: {
  direction: StepDirection
  account: TwitchAccount
  onFinish: (channels: TwitchChannel[]) => void
}) {
  const colors = useTheme()
  const followed = useFollowedChannels(account, true)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Map<string, TwitchChannel>>(() => new Map())
  const [extras, setExtras] = useState<FollowedChannelRow[]>([])
  const [looking, setLooking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const needle = normalizeChannelLogin(query)

  const items = useMemo<Item[]>(() => {
    const own = ownRow(account)
    const seen = new Set<string>()
    const rows: Item[] = []
    const push = (channel: FollowedChannelRow, isOwn = false) => {
      if (seen.has(channel.login)) return
      seen.add(channel.login)
      if (
        needle &&
        !channel.login.includes(needle) &&
        !channel.displayName.toLowerCase().includes(needle)
      )
        return
      rows.push({ kind: 'channel', channel, own: isOwn })
    }
    push(own, true)
    extras.forEach((row) => push(row))
    followed.rows.forEach((row) => push(row))
    if (needle && !seen.has(needle)) rows.push({ kind: 'add', login: needle })
    return rows
  }, [account, extras, followed.rows, needle])

  const toggle = (channel: TwitchChannel) => {
    setSelected((current) => {
      const next = new Map(current)
      if (next.has(channel.login)) next.delete(channel.login)
      else next.set(channel.login, channel)
      return next
    })
  }

  const addByLogin = async (login: string) => {
    if (looking) return
    setLooking(true)
    setError(null)
    try {
      const [user] = await fetchTwitchUsersByLogin([login], account.accessToken, account.clientId)
      if (!user) {
        setError(`No Twitch channel named "${login}".`)
        return
      }
      const row: FollowedChannelRow = {
        login: user.login,
        displayName: user.displayName,
        profileImageUrl: user.profileImageUrl,
        live: null,
      }
      setExtras((current) => [row, ...current.filter((entry) => entry.login !== row.login)])
      setSelected((current) => new Map(current).set(row.login, toChannel(row)))
      setQuery('')
    } catch {
      setError('Could not reach Twitch. Try again.')
    } finally {
      setLooking(false)
    }
  }

  const picked = [...selected.values()]

  const listNote = followed.missingScope
    ? "Peepochat can't see who you follow with this sign-in. Search for a channel by name."
    : followed.error
      ? followed.error
      : !followed.loading && followed.rows.length === 0 && !needle
        ? "You don't follow any channels yet. Search for one by name."
        : null

  return (
    <StepLayout
      direction={direction}
      fill
      title="Pick channels to start with"
      description="They'll sit in your sidebar. You can add more any time."
      actions={
        <>
          {picked.length > 0 ? (
            <View style={styles.selection}>
              <View style={styles.stack}>
                {picked.slice(0, 4).map((channel, index) => (
                  <View
                    key={channel.login}
                    style={[
                      styles.stackItem,
                      { marginLeft: index === 0 ? 0 : -8, borderColor: colors.tray },
                    ]}
                  >
                    <ChannelAvatar login={channel.login} uri={channel.profileImageUrl} size={24} />
                  </View>
                ))}
              </View>
              <Text
                style={[styles.selectionText, { color: colors.textSecondary }]}
                numberOfLines={1}
              >
                {describeSelection(picked)}
              </Text>
            </View>
          ) : null}
          <PrimaryButton
            label="Start chatting"
            onPress={() => onFinish(picked)}
            disabled={picked.length === 0}
          />
          {picked.length === 0 ? <TrayNote>Pick at least one channel.</TrayNote> : null}
        </>
      }
    >
      <View style={styles.searchWrap}>
        <View
          style={[
            styles.search,
            { backgroundColor: colors.backgroundElement, borderColor: colors.chromeButtonBorder },
          ]}
        >
          <Icon name="search" size={18} color={colors.textSecondary} />
          <TextInput
            value={query}
            onChangeText={(value) => {
              setQuery(value)
              setError(null)
            }}
            placeholder="Search followed channels or enter a name"
            placeholderTextColor={colors.textSecondary}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            cursorColor={colors.chatLink}
            onSubmitEditing={() => {
              if (!needle) return
              const first =
                items.find((item) => item.kind === 'channel' && item.channel.login === needle) ??
                items[0]
              if (!first) return
              if (first.kind === 'add') void addByLogin(first.login)
              else {
                if (!selected.has(first.channel.login)) toggle(toChannel(first.channel))
                setQuery('')
              }
            }}
            style={[styles.searchInput, { color: colors.text }]}
            accessibilityLabel="Search channels"
          />
          {looking || (followed.loading && followed.rows.length === 0) ? (
            <LoadingIndicator color={colors.chatLink} size={24} />
          ) : null}
        </View>
        {error ? (
          <Text style={[styles.inlineNote, { color: colors.destructive }]}>{error}</Text>
        ) : null}
      </View>

      <FlatList
        style={styles.list}
        contentContainerStyle={styles.listContent}
        data={items}
        keyExtractor={(item) => (item.kind === 'add' ? `add:${item.login}` : item.channel.login)}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={14}
        renderItem={({ item }) => {
          if (item.kind === 'add') {
            return (
              <Pressable
                onPress={() => void addByLogin(item.login)}
                accessibilityRole="button"
                android_ripple={{ color: colors.backgroundSelected }}
                style={styles.row}
              >
                <View style={[styles.addIcon, { backgroundColor: colors.backgroundElement }]}>
                  <Icon name="add" size={20} color={colors.text} />
                </View>
                <Text
                  style={[styles.rowName, styles.rowText, { color: colors.text }]}
                  numberOfLines={1}
                >
                  Add <Text style={{ color: colors.chatLink }}>{item.login}</Text>
                </Text>
              </Pressable>
            )
          }
          const { channel, own } = item
          const checked = selected.has(channel.login)
          return (
            <Pressable
              onPress={() => {
                toggleHaptic(!checked)
                toggle(toChannel(channel))
              }}
              accessibilityRole="checkbox"
              accessibilityState={{ checked }}
              accessibilityLabel={channel.displayName}
              android_ripple={{ color: colors.backgroundSelected }}
              style={styles.row}
            >
              <ChannelAvatar
                login={channel.login}
                uri={channel.profileImageUrl}
                size={40}
                live={Boolean(channel.live)}
              />
              <View style={styles.rowText}>
                <Text style={[styles.rowName, { color: colors.text }]} numberOfLines={1}>
                  {channel.displayName}
                </Text>
                {own ? (
                  <Text style={[styles.rowMeta, { color: colors.textSecondary }]}>
                    Your channel
                  </Text>
                ) : channel.live ? (
                  <Text style={[styles.rowMeta, { color: colors.textSecondary }]} numberOfLines={1}>
                    <Text style={{ color: colors.live }}>● </Text>
                    {formatViewers(channel.live.viewerCount)}
                    {channel.live.gameName ? ` · ${channel.live.gameName}` : ''}
                  </Text>
                ) : null}
              </View>
              <CheckCircle checked={checked} />
            </Pressable>
          )
        }}
        ListFooterComponent={
          listNote ? (
            <Text style={[styles.inlineNote, styles.listNote, { color: colors.textSecondary }]}>
              {listNote}
            </Text>
          ) : undefined
        }
      />
    </StepLayout>
  )
}

const styles = StyleSheet.create({
  searchWrap: {
    paddingHorizontal: Spacing.four - 4,
    gap: Spacing.two,
    paddingBottom: Spacing.two,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    height: 46,
    borderRadius: Radius.md,
    borderWidth: 1,
    paddingHorizontal: Spacing.three - 4,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    fontFamily: Fonts.regular,
    paddingVertical: 0,
  },
  inlineNote: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: Fonts.regular,
  },
  listNote: {
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three - 4,
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingBottom: Spacing.three,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three - 4,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
  },
  addIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowText: {
    flex: 1,
  },
  rowName: {
    fontSize: 15,
    fontFamily: Fonts.semiBold,
  },
  rowMeta: {
    fontSize: 12,
    fontFamily: Fonts.regular,
  },
  check: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  stack: {
    flexDirection: 'row',
  },
  stackItem: {
    borderRadius: 14,
    borderWidth: 2,
  },
  selectionText: {
    flex: 1,
    fontSize: 13,
    fontFamily: Fonts.medium,
  },
})
