import { useCallback, useDeferredValue, useMemo, useState, useSyncExternalStore } from 'react'
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'

import { UserCardSheet } from '@/components/cards/user-card-sheet'
import { useChatDisplay } from '@/components/chat/chat-display'
import { Icon } from '@/components/ui/icon'
import { Sheet, SheetScrollable } from '@/components/ui/sheet'
import { Fonts, Radius, Spacing } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'
import { chatStore, type ChannelChatter } from '@/lib/chat/chat-store'
import type { UserCardTarget } from '@/lib/chat/user-card'

type Sort = 'alpha' | 'recency'

type ListRow =
  | { kind: 'header'; key: string; label: string; count: number }
  | { kind: 'chatter'; key: string; chatter: ChannelChatter }

const HEADER_HEIGHT = 36
const ROW_HEIGHT = 40

// Same groups and order as Peepochat's chatters panel.
const GROUPS: { id: string; label: string; matches: (chatter: ChannelChatter) => boolean }[] = [
  { id: 'broadcaster', label: 'Broadcaster', matches: (chatter) => chatter.isBroadcaster },
  { id: 'moderators', label: 'Moderators', matches: (chatter) => chatter.isModerator },
  { id: 'vips', label: 'VIPs', matches: (chatter) => chatter.isVip },
  { id: 'chatters', label: 'Chatters', matches: () => true },
]

const NO_CHATTERS: ChannelChatter[] = []

type Sortable = { chatter: ChannelChatter; name: string }

// Plain comparison on a lowercased key; localeCompare is slow on Hermes for big lists.
function compare(left: Sortable, right: Sortable, sort: Sort) {
  if (sort === 'recency' && left.chatter.lastSeenAt !== right.chatter.lastSeenAt) {
    return right.chatter.lastSeenAt - left.chatter.lastSeenAt
  }
  return left.name < right.name ? -1 : left.name > right.name ? 1 : 0
}

function buildRows(chatters: ChannelChatter[], query: string, sort: Sort): ListRow[] {
  const needle = query.trim().replace(/^@/, '').toLowerCase()
  const buckets: Sortable[][] = GROUPS.map(() => [])
  for (const chatter of chatters) {
    const name = chatter.displayName.toLowerCase()
    if (needle && !chatter.login.startsWith(needle) && !name.startsWith(needle)) {
      continue
    }
    buckets[GROUPS.findIndex((group) => group.matches(chatter))]!.push({ chatter, name })
  }

  const rows: ListRow[] = []
  GROUPS.forEach((group, index) => {
    const members = buckets[index]!
    if (members.length === 0) return
    members.sort((left, right) => compare(left, right, sort))
    rows.push({ kind: 'header', key: `header:${group.id}`, label: group.label, count: members.length })
    for (const { chatter } of members) rows.push({ kind: 'chatter', key: chatter.login, chatter })
  })
  return rows
}

/** Everyone seen talking in a channel this session, grouped by role. */
export function ChattersSheet({ login, onClose }: { login: string | null; onClose: () => void }) {
  const colors = useTheme()
  const [shownLogin, setShownLogin] = useState(login)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('alpha')
  const [card, setCard] = useState<UserCardTarget | null>(null)

  // Keep the list on screen while the sheet animates out.
  if (login && login !== shownLogin) {
    setShownLogin(login)
    setQuery('')
    setCard(null)
  }

  // Only listen to the store while the sheet is open; while it animates out,
  // the last channel's cached list stays on screen.
  const subscribe = useCallback(
    (listener: () => void) =>
      login ? chatStore.subscribeChatters(login, listener) : () => {},
    [login]
  )
  const getSnapshot = useCallback(
    () => (shownLogin ? chatStore.getChatters(shownLogin) : NO_CHATTERS),
    [shownLogin]
  )
  const allChatters = useSyncExternalStore(subscribe, getSnapshot)
  const { blocked } = useChatDisplay()
  const chatters = useMemo(
    () => (blocked ? allChatters.filter((chatter) => !blocked(null, chatter.login)) : allChatters),
    [allChatters, blocked]
  )

  // Typing stays responsive while big channels filter and sort.
  const listQuery = useDeferredValue(query)
  const rows = useMemo(() => buildRows(chatters, listQuery, sort), [chatters, listQuery, sort])

  const layout = useMemo(() => {
    const offsets: number[] = []
    let offset = 0
    for (const row of rows) {
      offsets.push(offset)
      offset += row.kind === 'header' ? HEADER_HEIGHT : ROW_HEIGHT
    }
    return offsets
  }, [rows])

  const getItemLayout = useCallback(
    (_: ArrayLike<ListRow> | null | undefined, index: number) => ({
      length: rows[index]?.kind === 'header' ? HEADER_HEIGHT : ROW_HEIGHT,
      offset: layout[index] ?? 0,
      index,
    }),
    [layout, rows]
  )

  const renderItem = useCallback(
    ({ item }: { item: ListRow }) =>
      item.kind === 'header' ? (
        <Text style={[styles.groupHeader, { color: colors.textSecondary }]} numberOfLines={1}>
          {item.label} <Text style={styles.groupCount}>— {item.count}</Text>
        </Text>
      ) : (
        <Pressable
          onPress={() =>
            setCard({
              login: item.chatter.login,
              displayName: item.chatter.displayName,
              userId: null,
              isModerator: item.chatter.isModerator,
              isVip: item.chatter.isVip,
            })
          }
          accessibilityRole="button"
          style={({ pressed }) => pressed && { backgroundColor: colors.backgroundElement }}>
          <Text style={[styles.chatter, { color: colors.text }]} numberOfLines={1}>
            {item.chatter.displayName}
          </Text>
        </Pressable>
      ),
    [colors]
  )

  const empty = listQuery.trim() ? 'No chatters match that name.' : 'Chatters appear here as they talk.'

  return (
    <Sheet visible={login !== null} onClose={onClose} maxHeight="85%" fill>
      <View style={styles.titleRow}>
        <Text style={[styles.title, { color: colors.text }]}>Chatters</Text>
        <Text style={[styles.total, { color: colors.textSecondary }]}>{chatters.length}</Text>
      </View>

      <View style={styles.controls}>
        <View
          style={[
            styles.search,
            { backgroundColor: colors.backgroundElement, borderColor: colors.chromeButtonBorder },
          ]}>
          <Icon name="search" size={18} color={colors.textSecondary} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search for chatters"
            placeholderTextColor={colors.textSecondary}
            autoCapitalize="none"
            autoCorrect={false}
            cursorColor={colors.chatLink}
            style={[styles.searchInput, { color: colors.text }]}
          />
        </View>
        <Pressable
          onPress={() => setSort((current) => (current === 'alpha' ? 'recency' : 'alpha'))}
          accessibilityRole="button"
          accessibilityLabel={sort === 'alpha' ? 'Sort by recent' : 'Sort alphabetically'}
          style={({ pressed }) => [
            styles.sort,
            {
              backgroundColor: pressed ? colors.backgroundSelected : colors.backgroundElement,
              borderColor: colors.chromeButtonBorder,
            },
          ]}>
          <Icon name={sort === 'alpha' ? 'sortAlpha' : 'clock'} size={18} color={colors.text} />
        </Pressable>
      </View>

      {rows.length === 0 ? (
        <View style={styles.empty}>
          <Icon name="users" size={22} color={colors.textSecondary} />
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>{empty}</Text>
        </View>
      ) : (
        <SheetScrollable>
          <FlatList
            style={styles.list}
            data={rows}
            keyExtractor={(row) => row.key}
            renderItem={renderItem}
            getItemLayout={getItemLayout}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            initialNumToRender={20}
            maxToRenderPerBatch={20}
            windowSize={7}
            removeClippedSubviews
            contentContainerStyle={styles.listContent}
          />
        </SheetScrollable>
      )}

      {/* Rendered inside this sheet so it stacks on top of it (iOS can't show sibling modals). */}
      {shownLogin ? (
        <UserCardSheet target={card} channelLogin={shownLogin} onClose={() => setCard(null)} />
      ) : null}
    </Sheet>
  )
}

const styles = StyleSheet.create({
  titleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
  },
  title: {
    fontSize: 17,
    fontFamily: Fonts.bold,
  },
  total: {
    fontSize: 14,
    fontFamily: Fonts.medium,
  },
  controls: {
    flexDirection: 'row',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
  },
  search: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    height: 40,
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
  sort: {
    width: 40,
    height: 40,
    borderRadius: Radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.three,
  },
  groupHeader: {
    height: HEADER_HEIGHT,
    paddingTop: Spacing.three - 4,
    fontSize: 12,
    fontFamily: Fonts.semiBold,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  groupCount: {
    fontFamily: Fonts.regular,
  },
  chatter: {
    height: ROW_HEIGHT,
    lineHeight: ROW_HEIGHT,
    fontSize: 15,
    fontFamily: Fonts.medium,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    padding: Spacing.four,
  },
  emptyText: {
    fontSize: 14,
    fontFamily: Fonts.regular,
    textAlign: 'center',
  },
})
