import { useMemo, useState, type ReactNode } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'

import { ChannelAvatar } from '@/components/chrome/channel-avatar'
import { SettingsSegmented } from '@/components/settings/settings-primitives'
import { Icon, type IconName } from '@/components/ui/icon'
import { MorphPressable } from '@/components/ui/morph-pressable'
import { Sheet, SheetScrollable } from '@/components/ui/sheet'
import { Fonts, Shape, Spacing, type ThemeColors } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'
import {
  HAS_OPTIONS,
  ROLE_OPTIONS,
  type ChatSearchChannel,
  type ChatSearchFilter,
  type ChatSearchFilterKey,
  type ChatSearchUser,
} from '@/lib/search/chat-search'

type Page = 'kinds' | 'in' | 'from' | 'role' | 'content' | 'type'
type Mode = 'include' | 'exclude'

const MODE_OPTIONS = [
  { value: 'include', label: 'Only show' },
  { value: 'exclude', label: 'Hide' },
] as const

const MAX_USERS = 50
const LOGIN_PATTERN = /^[a-z0-9_]{1,25}$/

const KINDS: {
  page: Exclude<Page, 'kinds'>
  icon: IconName
  label: string
  include: string
  exclude: string
}[] = [
  {
    page: 'in',
    icon: 'chat',
    label: 'Channel',
    include: 'Messages in a channel',
    exclude: 'Leave a channel out',
  },
  {
    page: 'from',
    icon: 'avatar',
    label: 'User',
    include: 'Messages from someone',
    exclude: 'Leave someone out',
  },
  {
    page: 'role',
    icon: 'addMod',
    label: 'Role',
    include: 'Mods, VIPs, subs or the broadcaster',
    exclude: 'Leave out mods, VIPs, subs…',
  },
  {
    page: 'content',
    icon: 'link',
    label: 'Content',
    include: 'Links, emotes, replies, cheers…',
    exclude: 'Leave out links, emotes, replies…',
  },
  {
    page: 'type',
    icon: 'star',
    label: 'Message type',
    include: 'Subs, raids, announcements, mod actions…',
    exclude: 'Leave out chat, events, mod actions…',
  },
]

const PAGE_TITLES: Record<Exclude<Page, 'kinds'>, string> = {
  in: 'Channel',
  from: 'User',
  role: 'Role',
  content: 'Content',
  type: 'Message type',
}

export const HAS_ICONS: Record<string, IconName> = {
  link: 'link',
  emote: 'emoji',
  gif: 'image',
  mention: 'mention',
  reply: 'reply',
  bits: 'vip',
  first: 'firstMessage',
  chat: 'chat',
  event: 'star',
  sub: 'star',
  newsub: 'star',
  resub: 'star',
  gift: 'gift',
  upgrade: 'gift',
  raid: 'users',
  announcement: 'megaphone',
  notice: 'info',
  modaction: 'shield',
  ban: 'ban',
  timeout: 'timer',
}

export const ROLE_ICONS: Record<string, IconName> = {
  mod: 'addMod',
  vip: 'vip',
  subscriber: 'star',
  broadcaster: 'live',
}

export function SearchFilterSheet({
  visible,
  channels,
  users,
  onAdd,
  onClose,
}: {
  visible: boolean
  channels: ChatSearchChannel[]
  users: ChatSearchUser[]
  onAdd: (filter: ChatSearchFilter) => void
  onClose: () => void
}) {
  const colors = useTheme()
  const [page, setPage] = useState<Page>('kinds')
  const [mode, setMode] = useState<Mode>('include')
  const [userQuery, setUserQuery] = useState('')
  const [wasVisible, setWasVisible] = useState(visible)

  if (visible !== wasVisible) {
    setWasVisible(visible)
    if (visible) {
      setPage('kinds')
      setMode('include')
      setUserQuery('')
    }
  }

  const negated = mode === 'exclude'
  const pick = (key: ChatSearchFilterKey, value: string) => {
    onAdd({ key, value, negated })
    onClose()
  }

  const title = page === 'kinds' ? 'Add a filter' : PAGE_TITLES[page]

  return (
    <Sheet visible={visible} onClose={onClose} maxHeight="80%" fill>
      <View style={styles.header}>
        {page === 'kinds' ? null : (
          <MorphPressable
            onPress={() => setPage('kinds')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Back to filter types"
            radius={BACK_SIZE / 2}
            pressedRadius={Shape.medium}
            style={({ pressed }) => [
              styles.back,
              { backgroundColor: pressed ? colors.backgroundSelected : colors.backgroundElement },
            ]}
          >
            <Icon name="back" size={20} color={colors.text} />
          </MorphPressable>
        )}
        <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
          {title}
        </Text>
      </View>
      <View style={styles.mode}>
        <SettingsSegmented value={mode} options={MODE_OPTIONS} onChange={setMode} />
      </View>
      {page === 'from' ? (
        <View style={[styles.field, { backgroundColor: colors.backgroundElement }]}>
          <Icon name="search" size={20} color={colors.textSecondary} />
          <TextInput
            value={userQuery}
            onChangeText={setUserQuery}
            onSubmitEditing={() => {
              const login = userQuery.trim().replace(/^@/, '').toLowerCase()
              if (LOGIN_PATTERN.test(login)) pick('from', login)
            }}
            placeholder="Type a username"
            placeholderTextColor={colors.textSecondary}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            returnKeyType="done"
            cursorColor={colors.chatLink}
            selectionColor={colors.primary}
            accessibilityLabel="Username"
            style={[styles.fieldInput, { color: colors.text }]}
          />
        </View>
      ) : null}
      <SheetScrollable>
        <ScrollView
          style={styles.list}
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {page === 'kinds' ? (
            KINDS.map((kind) => (
              <OptionRow
                key={kind.page}
                colors={colors}
                leading={<Icon name={kind.icon} size={20} color={colors.textSecondary} />}
                label={kind.label}
                detail={negated ? kind.exclude : kind.include}
                chevron
                onPress={() => setPage(kind.page)}
              />
            ))
          ) : page === 'in' ? (
            <ChannelOptions
              channels={channels}
              negated={negated}
              colors={colors}
              onPick={(value) => pick('in', value)}
            />
          ) : page === 'from' ? (
            <UserOptions
              users={users}
              query={userQuery}
              colors={colors}
              onPick={(value) => pick('from', value)}
            />
          ) : page === 'role' ? (
            ROLE_OPTIONS.map((option) => (
              <OptionRow
                key={option.value}
                colors={colors}
                leading={
                  <Icon name={ROLE_ICONS[option.value]!} size={20} color={colors.textSecondary} />
                }
                label={option.description}
                onPress={() => pick('role', option.value)}
              />
            ))
          ) : (
            HAS_OPTIONS[page].map((option) => (
              <OptionRow
                key={option.value}
                colors={colors}
                leading={
                  <Icon
                    name={HAS_ICONS[option.value] ?? 'chat'}
                    size={20}
                    color={colors.textSecondary}
                  />
                }
                label={option.label}
                detail={option.description}
                onPress={() => pick('has', option.value)}
              />
            ))
          )}
        </ScrollView>
      </SheetScrollable>
    </Sheet>
  )
}

function ChannelOptions({
  channels,
  negated,
  colors,
  onPick,
}: {
  channels: ChatSearchChannel[]
  negated: boolean
  colors: ThemeColors
  onPick: (value: string) => void
}) {
  return (
    <>
      {negated ? null : (
        <OptionRow
          colors={colors}
          leading={<Icon name="users" size={20} color={colors.textSecondary} />}
          label="All channels"
          onPress={() => onPick('*')}
        />
      )}
      {channels.map((channel) => (
        <OptionRow
          key={channel.login}
          colors={colors}
          leading={<ChannelAvatar login={channel.login} uri={channel.profileImageUrl} size={28} />}
          label={channel.displayName}
          detail={channel.displayName.toLowerCase() === channel.login ? null : `#${channel.login}`}
          onPress={() => onPick(channel.login)}
        />
      ))}
    </>
  )
}

function UserOptions({
  users,
  query,
  colors,
  onPick,
}: {
  users: ChatSearchUser[]
  query: string
  colors: ThemeColors
  onPick: (value: string) => void
}) {
  const needle = query.trim().replace(/^@/, '').toLowerCase()
  const matches = useMemo(
    () =>
      users
        .filter(
          (user) =>
            !needle ||
            user.userName.toLowerCase().startsWith(needle) ||
            user.displayName.toLowerCase().startsWith(needle),
        )
        .slice(0, MAX_USERS),
    [needle, users],
  )
  const typed =
    LOGIN_PATTERN.test(needle) && !matches.some((user) => user.userName.toLowerCase() === needle)

  return (
    <>
      {typed ? (
        <OptionRow
          colors={colors}
          leading={<Icon name="mention" size={20} color={colors.textSecondary} />}
          label={`@${needle}`}
          detail="Use this username"
          onPress={() => onPick(needle)}
        />
      ) : null}
      {matches.map((user) => (
        <OptionRow
          key={user.userName.toLowerCase()}
          colors={colors}
          leading={<Icon name="avatar" size={20} color={colors.textSecondary} />}
          label={user.displayName}
          detail={
            user.displayName.toLowerCase() === user.userName.toLowerCase()
              ? null
              : `@${user.userName}`
          }
          onPress={() => onPick(user.userName)}
        />
      ))}
      {!typed && matches.length === 0 ? (
        <Text style={[styles.empty, { color: colors.textSecondary }]}>
          {needle
            ? 'No recent chatters match that name.'
            : 'People who chatted recently show up here.'}
        </Text>
      ) : null}
    </>
  )
}

function OptionRow({
  colors,
  leading,
  label,
  detail,
  chevron = false,
  onPress,
}: {
  colors: ThemeColors
  leading: ReactNode
  label: string
  detail?: string | null
  chevron?: boolean
  onPress: () => void
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={detail ? `${label}, ${detail}` : label}
      android_ripple={{ color: colors.backgroundSelected }}
      style={({ pressed }) => [
        styles.row,
        pressed && { backgroundColor: colors.backgroundElement },
      ]}
    >
      <View style={styles.leading}>{leading}</View>
      <View style={styles.rowText}>
        <Text style={[styles.rowLabel, { color: colors.text }]} numberOfLines={1}>
          {label}
        </Text>
        {detail ? (
          <Text style={[styles.rowDetail, { color: colors.textSecondary }]} numberOfLines={1}>
            {detail}
          </Text>
        ) : null}
      </View>
      {chevron ? <Icon name="chevronRight" size={18} color={colors.textSecondary} /> : null}
    </Pressable>
  )
}

const BACK_SIZE = 40
const FIELD_HEIGHT = 48

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 2,
    minHeight: 36,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.one,
  },
  back: {
    width: BACK_SIZE,
    height: BACK_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    fontSize: 18,
    fontFamily: Fonts.bold,
  },
  mode: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two + 2,
    paddingBottom: Spacing.two,
  },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    height: FIELD_HEIGHT,
    marginHorizontal: Spacing.three,
    marginBottom: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: FIELD_HEIGHT / 2,
  },
  fieldInput: {
    flex: 1,
    height: '100%',
    paddingVertical: 0,
    fontSize: 15,
    fontFamily: Fonts.regular,
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: Spacing.two,
    paddingBottom: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three - 4,
    minHeight: 54,
    paddingHorizontal: Spacing.three - 4,
    paddingVertical: Spacing.one + 2,
    borderRadius: Shape.large,
    overflow: 'hidden',
  },
  leading: {
    width: 28,
    alignItems: 'center',
  },
  rowText: {
    flex: 1,
    gap: 1,
  },
  rowLabel: {
    fontSize: 15,
    fontFamily: Fonts.semiBold,
  },
  rowDetail: {
    fontSize: 13,
    lineHeight: 17,
    fontFamily: Fonts.regular,
  },
  empty: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.four,
    fontSize: 14,
    lineHeight: 20,
    fontFamily: Fonts.regular,
    textAlign: 'center',
  },
})
