import { useMemo, useRef, useState } from 'react'
import {
  Pressable,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputInstance,
} from 'react-native'

import { ChannelAvatar } from '@/components/chrome/channel-avatar'
import { formatViewers } from '@/components/chrome/top-bar'
import { LoadingIndicator } from '@/components/ui/loading-indicator'
import { Icon } from '@/components/ui/icon'
import { Skeleton } from '@/components/ui/skeleton'
import { Sheet, SheetScrollable } from '@/components/ui/sheet'
import { Fonts, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useFollowedChannels, type FollowedChannelRow } from '@/hooks/twitch/use-followed-channels'
import { useTheme } from '@/hooks/use-theme'
import { fetchTwitchUsersByLogin } from '@/lib/twitch/twitch-api'
import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'

type Props = {
  visible: boolean
  onClose: () => void
  onAdded?: () => void
}

type ListItem = { kind: 'channel'; channel: FollowedChannelRow } | { kind: 'add'; login: string }
type Section = { key: string; title: string | null; data: ListItem[] }

export function AddChannelModal({ visible, onClose, onAdded }: Props) {
  const colors = useTheme()
  const { account, channels, addChannel, setActiveChannel } = usePeepochat()
  const followed = useFollowedChannels(account, visible)
  const [query, setQuery] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const inputRef = useRef<TextInputInstance>(null)
  const session = useRef(0)

  const needle = normalizeChannelLogin(query)
  const added = useMemo(() => new Set(channels.map((channel) => channel.login)), [channels])

  const sections = useMemo<Section[]>(() => {
    const matches = needle
      ? followed.rows.filter(
          (row) => row.login.includes(needle) || row.displayName.toLowerCase().includes(needle),
        )
      : followed.rows
    const live = matches.filter((row) => row.live)
    const offline = matches.filter((row) => !row.live)
    const result: Section[] = []
    const addRow: Section | null =
      needle && !matches.some((row) => row.login === needle)
        ? { key: 'add', title: null, data: [{ kind: 'add', login: needle }] }
        : null

    if (addRow && matches.length === 0) result.push(addRow)
    if (live.length > 0) {
      result.push({
        key: 'live',
        title: `Live · ${live.length}`,
        data: live.map((channel) => ({ kind: 'channel', channel })),
      })
    }
    if (offline.length > 0) {
      result.push({
        key: 'offline',
        title: `Offline · ${offline.length}`,
        data: offline.map((channel) => ({ kind: 'channel', channel })),
      })
    }
    if (addRow && matches.length > 0) result.push(addRow)
    return result
  }, [followed.rows, needle])

  const close = () => {
    session.current += 1
    setQuery('')
    setError(null)
    onClose()
  }

  const open = (login: string, displayName: string, profileImageUrl: string | null) => {
    if (added.has(login)) {
      setActiveChannel(login)
    } else {
      addChannel({ login, displayName, profileImageUrl: profileImageUrl ?? undefined })
    }
    onAdded?.()
    close()
  }

  const addByLogin = async (login: string) => {
    if (!account || adding) return
    const started = session.current
    setAdding(true)
    setError(null)
    try {
      const [user] = await fetchTwitchUsersByLogin([login], account.accessToken, account.clientId)
      if (started !== session.current) return
      if (!user) {
        setError(`No Twitch channel named "${login}".`)
        return
      }
      open(user.login, user.displayName, user.profileImageUrl)
    } catch {
      if (started === session.current) setError('Could not reach Twitch. Try again.')
    } finally {
      setAdding(false)
    }
  }

  const submit = () => {
    if (!needle) return
    const items = sections.flatMap((section) => section.data)
    const first =
      items.find((item) => item.kind === 'channel' && item.channel.login === needle) ?? items[0]
    if (first?.kind === 'channel') {
      open(first.channel.login, first.channel.displayName, first.channel.profileImageUrl)
    } else {
      void addByLogin(needle)
    }
  }

  const emptyMessage = followed.missingScope
    ? 'Sign out and back in to see the channels you follow. You can still add any channel by name.'
    : followed.error
      ? followed.error
      : followed.loading
        ? null
        : needle
          ? null
          : "You don't follow any channels yet. Type a channel name to add it."

  return (
    <Sheet
      visible={visible}
      onClose={close}
      onOpened={() => inputRef.current?.focus()}
      maxHeight="85%"
      fill
    >
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.text }]}>Add a channel</Text>
        <View style={[styles.search, { backgroundColor: colors.backgroundElement }]}>
          <Icon name="search" size={20} color={colors.textSecondary} />
          <TextInput
            ref={inputRef}
            value={query}
            onChangeText={(value) => {
              setQuery(value)
              setError(null)
            }}
            placeholder="Search followed channels or enter a name"
            placeholderTextColor={colors.textSecondary}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="go"
            cursorColor={colors.chatLink}
            onSubmitEditing={submit}
            style={[styles.searchInput, { color: colors.text }]}
          />
          {adding ? <LoadingIndicator color={colors.chatLink} size={24} /> : null}
        </View>
        {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}
      </View>

      <SheetScrollable>
        <SectionList
          style={styles.list}
          sections={sections}
          keyExtractor={(item) => (item.kind === 'add' ? `add:${item.login}` : item.channel.login)}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          stickySectionHeadersEnabled={false}
          initialNumToRender={14}
          renderSectionHeader={({ section }) =>
            section.title ? (
              <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
                {section.title}
              </Text>
            ) : null
          }
          renderItem={({ item }) => {
            if (item.kind === 'add') {
              return (
                <Pressable
                  onPress={() => void addByLogin(item.login)}
                  accessibilityRole="button"
                  accessibilityLabel={`Add ${item.login}`}
                  android_ripple={{ color: colors.backgroundSelected }}
                  style={({ pressed }) => [
                    styles.row,
                    pressed && { backgroundColor: colors.backgroundElement },
                  ]}
                >
                  <View style={[styles.addIcon, { backgroundColor: colors.primaryContainer }]}>
                    <Icon name="add" size={20} color={colors.onPrimaryContainer} />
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
            const { channel } = item
            const { live } = channel
            const isAdded = added.has(channel.login)
            const activity = live
              ? [live.gameName, live.title.trim()].filter(Boolean).join(' · ')
              : ''
            return (
              <Pressable
                onPress={() => open(channel.login, channel.displayName, channel.profileImageUrl)}
                accessibilityRole="button"
                accessibilityLabel={[
                  channel.displayName,
                  live ? `live, ${formatViewers(live.viewerCount)} viewers` : null,
                  activity || null,
                ]
                  .filter(Boolean)
                  .join(', ')}
                accessibilityHint={isAdded ? 'Switches to this channel' : 'Adds this channel'}
                android_ripple={{ color: colors.backgroundSelected }}
                style={({ pressed }) => [
                  styles.row,
                  pressed && { backgroundColor: colors.backgroundElement },
                ]}
              >
                <ChannelAvatar login={channel.login} uri={channel.profileImageUrl} size={36} />
                <View style={styles.rowText}>
                  <View style={styles.nameLine}>
                    <Text
                      style={[styles.rowName, styles.name, { color: colors.text }]}
                      numberOfLines={1}
                    >
                      {channel.displayName}
                    </Text>
                    {live ? (
                      <View style={styles.viewers}>
                        <View style={[styles.liveDot, { backgroundColor: colors.live }]} />
                        <Text style={[styles.viewerCount, { color: colors.textSecondary }]}>
                          {formatViewers(live.viewerCount)}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  {activity ? (
                    <Text
                      style={[styles.rowMeta, { color: colors.textSecondary }]}
                      numberOfLines={1}
                    >
                      {live?.gameName ? <Text style={styles.game}>{live.gameName}</Text> : null}
                      {live?.gameName && live.title.trim() ? ACTIVITY_SEPARATOR : ''}
                      {live?.title.trim()}
                    </Text>
                  ) : null}
                </View>
                <View style={styles.trailing}>
                  {isAdded ? (
                    <Icon name="check" size={22} color={colors.textSecondary} />
                  ) : (
                    <View style={[styles.filledAdd, { backgroundColor: colors.primary }]}>
                      <Icon name="add" size={18} color={colors.primaryForeground} />
                    </View>
                  )}
                </View>
              </Pressable>
            )
          }}
          ListEmptyComponent={
            emptyMessage ? (
              <Text style={[styles.hint, { color: colors.textSecondary }]}>{emptyMessage}</Text>
            ) : followed.loading ? (
              <SkeletonRows />
            ) : undefined
          }
          ListFooterComponent={
            followed.missingScope && sections.length > 0 ? (
              <Text style={[styles.hint, { color: colors.textSecondary }]}>{emptyMessage}</Text>
            ) : undefined
          }
        />
      </SheetScrollable>
    </Sheet>
  )
}

const ACTIVITY_SEPARATOR = '  ·  '

const SKELETON_WIDTHS = ['46%', '62%', '38%', '54%', '42%', '58%'] as const

function SkeletonRows() {
  return (
    <View accessibilityLabel="Loading followed channels">
      {SKELETON_WIDTHS.map((width, index) => (
        <View key={index} style={styles.row}>
          <Skeleton style={styles.skeletonAvatar} />
          <View style={styles.rowText}>
            <Skeleton style={[styles.skeletonLine, { width }]} />
          </View>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: Spacing.three,
    gap: Spacing.three - 4,
    paddingBottom: Spacing.one,
  },
  title: {
    fontSize: 18,
    fontFamily: Fonts.bold,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    height: 48,
    borderRadius: 24,
    paddingHorizontal: Spacing.three,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    fontFamily: Fonts.regular,
    paddingVertical: 0,
  },
  error: {
    fontSize: 13,
    fontFamily: Fonts.regular,
  },
  list: {
    flex: 1,
  },
  sectionTitle: {
    fontSize: 12,
    fontFamily: Fonts.semiBold,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three - 4,
    paddingBottom: Spacing.one,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three - 4,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two - 1,
  },
  addIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowText: {
    flex: 1,
    gap: 1,
  },
  nameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  name: {
    flexShrink: 1,
  },
  viewers: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  viewerCount: {
    fontSize: 13,
    fontFamily: Fonts.medium,
    fontVariant: ['tabular-nums'],
  },
  game: {
    fontFamily: Fonts.medium,
  },
  trailing: {
    width: 28,
    alignItems: 'center',
  },
  filledAdd: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skeletonAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  skeletonLine: {
    height: 14,
    borderRadius: 4,
  },
  rowName: {
    fontSize: 15,
    fontFamily: Fonts.semiBold,
  },
  rowMeta: {
    fontSize: 12,
    fontFamily: Fonts.regular,
  },
  hint: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: Fonts.regular,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three - 4,
  },
})
