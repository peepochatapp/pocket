import {
  memo,
  type ReactNode,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  BackHandler,
  FlatList,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
  type ScrollViewInstance,
  type TextInputInstance,
  type TextStyle,
  type ViewInstance,
} from 'react-native'
import { useKeyboardState, useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller'
import Animated, { useAnimatedStyle } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { EmoteCardSheet } from '@/components/cards/emote-card-sheet'
import { UserCardSheet } from '@/components/cards/user-card-sheet'
import { ChatDisplayOverride, useChatDisplay } from '@/components/chat/chat-display'
import {
  ChatRowBody,
  RowChannelContext,
  RowHighlightContext,
  type TextHighlight,
} from '@/components/chat/chat-message-row'
import { ChannelAvatar } from '@/components/chrome/channel-avatar'
import { SIDEBAR_RAIL_WIDTH, TOP_BAR_HEIGHT } from '@/components/chrome/constants'
import { HAS_ICONS, ROLE_ICONS, SearchFilterSheet } from '@/components/search/search-filter-sheet'
import { AdaptiveDialog } from '@/components/ui/adaptive-dialog'
import { ChromeButton } from '@/components/ui/chrome-button'
import { EmptyState } from '@/components/ui/empty-state'
import { ExpressiveShape } from '@/components/ui/expressive-shape'
import { Icon, type IconName } from '@/components/ui/icon'
import { MorphPressable } from '@/components/ui/morph-pressable'
import {
  POPOVER_MENU_WIDTH,
  PopoverMenu,
  PopoverMenuDivider,
  PopoverMenuRow,
  type MenuAnchor,
} from '@/components/ui/popover-menu'
import { SnackbarSlot } from '@/components/ui/snackbar'
import { Fonts, PressedOpacity, Shape, Spacing, type ThemeColors } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useFloatingLayout } from '@/hooks/use-adaptive-layout'
import { useBottomInset } from '@/hooks/use-bottom-inset'
import { useTheme } from '@/hooks/use-theme'
import { chatStore, type ChatRow, type SourceChannel } from '@/lib/chat/chat-store'
import type { UserCardTarget } from '@/lib/chat/user-card'
import type { EmoteStack } from '@/lib/chat/message-tokens'
import {
  collectRecentSearchUsers,
  describeChatSearchFilter,
  describeChatSearchFilterForAccessibility,
  getChatSearchSuggestions,
  getChatSearchTokenAtCursor,
  getChatSearchTokenFilterKey,
  isAllChannelsSearchValue,
  isChatSearchQueryActive,
  keywordHighlightPattern,
  mergeChatSearchFilters,
  parseChatSearchQuery,
  replaceChatSearchToken,
  resolveChannelSearchLogin,
  resolveChatSearchRole,
  resolveHasOption,
  resolveSearchChannelLogins,
  ROLE_OPTIONS,
  searchChatRows,
  serializeChatSearchQuery,
  splitCommittedSearchQuery,
  type ChatSearchChannel,
  type ChatSearchFilter,
  type ChatSearchResult,
  type ChatSearchSuggestion,
} from '@/lib/search/chat-search'
import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'

type ChannelRows = { channel: string; rows: readonly ChatRow[] }

type ListItem = {
  key: string
  result: ChatSearchResult
  channel: SourceChannel | null
  striped: boolean
}

const EMPTY_CHANNEL_ROWS: ChannelRows[] = []
const EMPTY_ROWS: readonly ChatRow[] = []
const FIELD_HEIGHT = 52
const CHIP_HEIGHT = 32
const MENU_GAP = 6
const MENU_EDGE = Spacing.two

const QUICK_FILTERS: { label: string; icon: IconName; filter: ChatSearchFilter }[] = [
  { label: 'Links', icon: 'link', filter: { key: 'has', value: 'link', negated: false } },
  { label: 'Mods', icon: 'addMod', filter: { key: 'role', value: 'mod', negated: false } },
  { label: 'Mentions', icon: 'mention', filter: { key: 'has', value: 'mention', negated: false } },
  { label: 'Events', icon: 'star', filter: { key: 'has', value: 'event', negated: false } },
  {
    label: 'Mod actions',
    icon: 'shield',
    filter: { key: 'has', value: 'modaction', negated: false },
  },
]

export type SearchRequest = {
  id: number
  channel: string | null
  user?: string | null
}

function useSearchRows(scope: string[], active: boolean, visible: boolean) {
  const [snapshot, setSnapshot] = useState<ReadonlyMap<string, readonly ChatRow[]> | null>(null)
  const [snapshotFor, setSnapshotFor] = useState(false)
  if (visible !== snapshotFor) {
    setSnapshotFor(visible)
    if (visible) setSnapshot(new Map())
  } else if (visible && active && snapshot) {
    const missing = scope.filter((login) => !snapshot.has(login))
    if (missing.length > 0) {
      const next = new Map(snapshot)
      for (const login of missing) next.set(login, chatStore.getRows(login))
      setSnapshot(next)
    }
  }
  const release = useCallback(() => setSnapshot(null), [])

  const key = scope.join('\0')
  const rows = useMemo<ChannelRows[]>(() => {
    if (!snapshot || !key) return EMPTY_CHANNEL_ROWS
    return key
      .split('\0')
      .map((channel) => ({ channel, rows: snapshot.get(channel) ?? EMPTY_ROWS }))
  }, [key, snapshot])
  return { rows, release }
}

export function SearchScreen({
  visible,
  request,
  onClose,
  onJump,
}: {
  visible: boolean
  request: SearchRequest | null
  onClose: () => void
  onJump: (result: ChatSearchResult) => void
}) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const bottomInset = useBottomInset()
  const floating = useFloatingLayout()
  const display = useChatDisplay()
  const { channels } = usePeepochat()
  const [filters, setFilters] = useState<ChatSearchFilter[]>([])
  const [remainder, setRemainder] = useState('')
  const [cursor, setCursor] = useState(0)
  const [focused, setFocused] = useState(false)
  const [appliedRequest, setAppliedRequest] = useState<number | null>(null)
  const [filterSheetOpen, setFilterSheetOpen] = useState(false)
  const [chipMenu, setChipMenu] = useState<{ index: number; anchor: MenuAnchor } | null>(null)
  const [userCard, setUserCard] = useState<{ target: UserCardTarget; channel: string } | null>(null)
  const [emoteCard, setEmoteCard] = useState<EmoteStack | null>(null)
  const inputRef = useRef<TextInputInstance>(null)

  const knownChannels = useMemo<ChatSearchChannel[]>(
    () =>
      channels.map((channel) => ({
        login: normalizeChannelLogin(channel.login),
        displayName: channel.displayName || channel.login,
        profileImageUrl: channel.profileImageUrl,
      })),
    [channels],
  )

  if (request && request.id !== appliedRequest) {
    setAppliedRequest(request.id)
    const channel = request.channel ? normalizeChannelLogin(request.channel) : null
    if (channel && request.user) {
      setFilters([
        { key: 'in', value: channel, negated: false },
        { key: 'from', value: request.user, negated: false },
      ])
      setRemainder('')
      setCursor(0)
    } else if (channel) {
      const scoped = filters.filter((filter) => filter.key === 'in')
      const sameScope =
        scoped.length === 1 &&
        !scoped[0]!.negated &&
        !isAllChannelsSearchValue(scoped[0]!.value) &&
        resolveChannelSearchLogin(scoped[0]!.value, knownChannels) === channel
      if (!sameScope) {
        setFilters([{ key: 'in', value: channel, negated: false }])
        setRemainder('')
        setCursor(0)
      }
    }
    setChipMenu(null)
    setFilterSheetOpen(false)
    setUserCard(null)
    setEmoteCard(null)
  }

  const query = serializeChatSearchQuery(filters, remainder)
  const parsed = useMemo(() => parseChatSearchQuery(query), [query])
  const hasQuery = isChatSearchQueryActive(parsed)
  const scopeLogins = useMemo(
    () => resolveSearchChannelLogins(parsed, knownChannels),
    [knownChannels, parsed],
  )
  const token = useMemo(
    () => getChatSearchTokenAtCursor(remainder, Math.min(cursor, remainder.length)),
    [cursor, remainder],
  )
  const wantsUsers = filterSheetOpen || getChatSearchTokenFilterKey(token) === 'from'
  const { rows: channelRows, release: releaseRows } = useSearchRows(
    scopeLogins,
    hasQuery || wantsUsers,
    visible,
  )
  const users = useMemo(
    () => (wantsUsers ? collectRecentSearchUsers(channelRows, display.blocked) : []),
    [channelRows, display.blocked, wantsUsers],
  )
  const suggestions = useMemo(
    () => getChatSearchSuggestions({ token, channels: knownChannels, users }),
    [knownChannels, token, users],
  )

  const searchedQuery = useDeferredValue(parsed)
  const searchedHasQuery = isChatSearchQueryActive(searchedQuery)
  const results = useMemo(
    () =>
      searchChatRows(channelRows, searchedQuery, {
        includeDeleted: display.deletedMessages !== 'remove',
        nicknames: display.nicknames,
        isHiddenUser: display.blocked,
      }),
    [channelRows, display.blocked, display.deletedMessages, display.nicknames, searchedQuery],
  )

  const showChannels = scopeLogins.length > 1
  const channelSources = useMemo(() => {
    const map = new Map<string, SourceChannel>()
    for (const channel of knownChannels) {
      map.set(channel.login, {
        login: channel.login,
        displayName: channel.displayName,
        avatarUrl: channel.profileImageUrl ?? '',
      })
    }
    return map
  }, [knownChannels])
  const items = useMemo<ListItem[]>(
    () =>
      results.map((result, index) => ({
        key: `${result.channel}:${result.row.id}`,
        result,
        channel: showChannels
          ? (channelSources.get(result.channel) ?? {
              login: result.channel,
              displayName: result.channel,
              avatarUrl: '',
            })
          : null,
        striped: display.alternatingRows && index % 2 === 1,
      })),
    [channelSources, display.alternatingRows, results, showChannels],
  )

  const highlightPattern = useMemo(() => keywordHighlightPattern(searchedQuery), [searchedQuery])
  const highlight = useMemo<TextHighlight | null>(
    () =>
      highlightPattern
        ? {
            pattern: highlightPattern,
            style: {
              backgroundColor: `${colors.primary}59`,
              color: colors.text,
            } satisfies TextStyle,
          }
        : null,
    [colors.primary, colors.text, highlightPattern],
  )

  const resultDisplay = useMemo(
    () =>
      display.timestampFormat === 'none'
        ? { ...display, timestampFormat: '24-hour' as const }
        : display,
    [display],
  )

  const channelInfo = useMemo(() => {
    const map = new Map<string, ChatSearchChannel>()
    for (const channel of knownChannels) map.set(channel.login, channel)
    return map
  }, [knownChannels])

  useEffect(() => {
    if (!visible) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose()
      return true
    })
    return () => subscription.remove()
  }, [onClose, visible])

  const applyText = useCallback((text: string, nextCursor: number) => {
    const split = splitCommittedSearchQuery(text, nextCursor)
    if (split.filters.length > 0) {
      setFilters((current) => mergeChatSearchFilters(current, split.filters))
      setRemainder(split.remainder)
      setCursor(split.remainder.length)
      return
    }
    setRemainder(text)
    setCursor(nextCursor)
  }, [])

  const handleChangeText = (text: string) => {
    applyText(text, editedCursor(remainder, text))
  }

  const applySuggestion = (suggestion: ChatSearchSuggestion) => {
    const next = replaceChatSearchToken(remainder, token, suggestion.insert)
    applyText(next.query, next.cursor)
    inputRef.current?.focus()
  }

  const addFilter = useCallback((filter: ChatSearchFilter) => {
    setFilters((current) => mergeChatSearchFilters(current, [filter]))
  }, [])

  const removeFilter = (index: number) => {
    setFilters((current) => current.filter((_, i) => i !== index))
  }

  const toggleFilter = (index: number) => {
    setFilters((current) =>
      current.map((filter, i) => (i === index ? { ...filter, negated: !filter.negated } : filter)),
    )
  }

  const clearSearch = () => {
    setFilters([])
    setRemainder('')
    setCursor(0)
  }

  const openFilterSheet = () => {
    Keyboard.dismiss()
    setFilterSheetOpen(true)
  }

  const handleSubmit = () => {
    if (getChatSearchTokenFilterKey(token) && !token.text.endsWith(':')) {
      const next = replaceChatSearchToken(remainder, token, token.text)
      applyText(next.query, next.cursor)
      return
    }
    Keyboard.dismiss()
  }

  const handleJump = useCallback(
    (result: ChatSearchResult) => {
      Keyboard.dismiss()
      onJump(result)
    },
    [onJump],
  )

  const handleUserPress = useCallback(
    (target: UserCardTarget, channel: string) => setUserCard({ target, channel }),
    [],
  )

  const renderItem = useCallback(
    ({ item }: { item: ListItem }) => (
      <SearchResultRow
        result={item.result}
        channel={item.channel}
        striped={item.striped}
        colors={colors}
        onPress={handleJump}
        onUserPress={handleUserPress}
        onEmotePress={setEmoteCard}
      />
    ),
    [colors, handleJump, handleUserPress],
  )

  const showSuggestions = focused && suggestions.length > 0
  const menuFilter = chipMenu ? (filters[chipMenu.index] ?? null) : null
  const bottomPadding = floating
    ? Spacing.three - 4
    : Math.max(bottomInset, Spacing.two) + Spacing.one

  return (
    <AdaptiveDialog
      visible={visible}
      onClose={onClose}
      closeLabel="Close search"
      onDismissed={releaseRows}
    >
      <View
        style={[
          styles.header,
          {
            backgroundColor: floating ? colors.background : colors.sidebar,
            borderBottomColor: colors.divider,
            paddingTop: floating ? 0 : insets.top,
          },
        ]}
      >
        <View style={styles.headerRow}>
          <View style={styles.titleInset} />
          <View style={styles.titleRow}>
            <Text
              style={[styles.title, { color: colors.text }]}
              numberOfLines={1}
              accessibilityRole="header"
            >
              Search
            </Text>
            {searchedHasQuery ? (
              <Text
                style={[styles.count, { color: colors.textSecondary }]}
                accessibilityLiveRegion="polite"
              >
                {results.length.toLocaleString()} {results.length === 1 ? 'result' : 'results'}
              </Text>
            ) : null}
          </View>
          <View style={styles.slot}>
            <ChromeButton icon="close" label="Close search" onPress={onClose} />
          </View>
        </View>
      </View>

      <KeyboardInsetView bottomInset={bottomInset} enabled={!floating}>
        <View style={styles.body}>
          {items.length > 0 ? (
            <ChatDisplayOverride value={resultDisplay}>
              <RowHighlightContext.Provider value={highlight}>
                <FlatList
                  data={items}
                  keyExtractor={itemKey}
                  renderItem={renderItem}
                  keyboardShouldPersistTaps="handled"
                  keyboardDismissMode="on-drag"
                  maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
                  initialNumToRender={16}
                  maxToRenderPerBatch={12}
                  windowSize={9}
                  indicatorStyle="white"
                  contentContainerStyle={styles.resultsContent}
                />
              </RowHighlightContext.Provider>
            </ChatDisplayOverride>
          ) : searchedHasQuery ? (
            <EmptyState
              icon="search"
              title={scopeLogins.length === 0 ? 'No channels to search' : 'No messages found'}
              message={
                scopeLogins.length === 0
                  ? 'Your channel filters leave nothing to search. Remove one to widen it.'
                  : 'Only messages still loaded in chat can be searched.'
              }
              action={{ label: 'Clear search', icon: 'close', onPress: clearSearch }}
            />
          ) : (
            <SearchIntro colors={colors} onAdd={addFilter} />
          )}
          <SnackbarSlot bottom={Spacing.two} />
        </View>

        <View
          style={[
            styles.bar,
            {
              borderTopColor: colors.divider,
              backgroundColor: colors.background,
              paddingBottom: bottomPadding,
            },
          ]}
        >
          {showSuggestions ? (
            <KeyboardSuggestionList
              suggestions={suggestions}
              colors={colors}
              onPick={applySuggestion}
            />
          ) : null}
          {filters.length > 0 ? (
            <FilterBar
              filters={filters}
              channels={knownChannels}
              channelInfo={channelInfo}
              colors={colors}
              onAdd={openFilterSheet}
              onOpenMenu={(index, anchor) => {
                Keyboard.dismiss()
                setChipMenu({ index, anchor })
              }}
              onRemove={removeFilter}
            />
          ) : null}
          <View style={styles.fieldRow}>
            {filters.length === 0 ? (
              <MorphPressable
                onPress={openFilterSheet}
                accessibilityRole="button"
                accessibilityLabel="Add a filter"
                radius={FIELD_HEIGHT / 2}
                pressedRadius={Shape.medium}
                style={({ pressed }) => [
                  styles.fieldButton,
                  {
                    backgroundColor: colors.primaryContainer,
                    opacity: pressed ? PressedOpacity.filled : 1,
                  },
                ]}
              >
                <Icon name="filter" size={22} color={colors.onPrimaryContainer} />
              </MorphPressable>
            ) : null}
            <Pressable
              onPress={() => inputRef.current?.focus()}
              style={[styles.field, { backgroundColor: colors.backgroundElement }]}
            >
              <Icon name="search" size={22} color={colors.textSecondary} />
              <TextInput
                ref={inputRef}
                value={remainder}
                onChangeText={handleChangeText}
                onSelectionChange={(event) => setCursor(event.nativeEvent.selection.end)}
                onKeyPress={(event) => {
                  if (
                    event.nativeEvent.key === 'Backspace' &&
                    remainder.length === 0 &&
                    filters.length > 0
                  ) {
                    setFilters((current) => current.slice(0, -1))
                  }
                }}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                onSubmitEditing={handleSubmit}
                submitBehavior="submit"
                autoFocus={remainder.length === 0 && filters.length === 0}
                placeholder={filters.length === 0 ? 'Search messages' : 'Add keywords'}
                placeholderTextColor={colors.textSecondary}
                autoCapitalize="none"
                autoCorrect={false}
                spellCheck={false}
                returnKeyType="search"
                cursorColor={colors.chatLink}
                selectionColor={colors.primary}
                accessibilityLabel="Search messages"
                style={[styles.input, { color: colors.text }]}
              />
              {hasQuery || remainder.length > 0 ? (
                <Pressable
                  onPress={() => {
                    clearSearch()
                    inputRef.current?.focus()
                  }}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                  style={({ pressed }) => [
                    styles.clear,
                    pressed && { opacity: PressedOpacity.icon },
                  ]}
                >
                  <Icon name="close" size={20} color={colors.textSecondary} />
                </Pressable>
              ) : null}
            </Pressable>
          </View>
        </View>
      </KeyboardInsetView>

      {chipMenu && menuFilter ? (
        <FilterChipMenu
          anchor={chipMenu.anchor}
          filter={menuFilter}
          onToggle={() => {
            toggleFilter(chipMenu.index)
            setChipMenu(null)
          }}
          onRemove={() => {
            removeFilter(chipMenu.index)
            setChipMenu(null)
          }}
          onClose={() => setChipMenu(null)}
        />
      ) : null}

      <SearchFilterSheet
        visible={filterSheetOpen}
        channels={knownChannels}
        users={users}
        onAdd={addFilter}
        onClose={() => setFilterSheetOpen(false)}
      />
      <UserCardSheet
        target={userCard?.target ?? null}
        channelLogin={userCard?.channel ?? ''}
        onClose={() => setUserCard(null)}
      />
      <EmoteCardSheet stack={emoteCard} onClose={() => setEmoteCard(null)} />
    </AdaptiveDialog>
  )
}

function editedCursor(previous: string, next: string) {
  let start = 0
  while (start < previous.length && start < next.length && previous[start] === next[start]) {
    start += 1
  }
  let end = 0
  while (
    end < previous.length - start &&
    end < next.length - start &&
    previous[previous.length - 1 - end] === next[next.length - 1 - end]
  ) {
    end += 1
  }
  return next.length - end
}

function itemKey(item: ListItem) {
  return item.key
}

function KeyboardInsetView({
  bottomInset,
  enabled,
  children,
}: {
  bottomInset: number
  enabled: boolean
  children: ReactNode
}) {
  const { height } = useReanimatedKeyboardAnimation()
  const style = useAnimatedStyle(() => {
    if (!enabled) return { paddingBottom: 0 }
    const keyboard = -height.get()
    return { paddingBottom: keyboard > 0 ? Math.max(keyboard - bottomInset + 6, 0) : 0 }
  })
  return <Animated.View style={[styles.body, style]}>{children}</Animated.View>
}

function filterLeading(
  filter: ChatSearchFilter,
  channel: ChatSearchChannel | null,
  color: string,
): ReactNode {
  switch (filter.key) {
    case 'in':
      return channel ? (
        <ChannelAvatar login={channel.login} uri={channel.profileImageUrl} size={20} />
      ) : (
        <Icon name="users" size={15} color={color} />
      )
    case 'from':
      return <Icon name="avatar" size={15} color={color} />
    case 'role': {
      const role = resolveChatSearchRole(filter.value)
      const option = ROLE_OPTIONS.find((candidate) => candidate.role === role)
      return (
        <Icon name={(option && ROLE_ICONS[option.value]) ?? 'addMod'} size={15} color={color} />
      )
    }
    case 'has': {
      const option = resolveHasOption(filter.value)
      return <Icon name={(option && HAS_ICONS[option.value]) ?? 'chat'} size={15} color={color} />
    }
  }
}

function FilterBar({
  filters,
  channels,
  channelInfo,
  colors,
  onAdd,
  onOpenMenu,
  onRemove,
}: {
  filters: ChatSearchFilter[]
  channels: ChatSearchChannel[]
  channelInfo: ReadonlyMap<string, ChatSearchChannel>
  colors: ThemeColors
  onAdd: () => void
  onOpenMenu: (index: number, anchor: MenuAnchor) => void
  onRemove: (index: number) => void
}) {
  const scrollRef = useRef<ScrollViewInstance>(null)
  const countRef = useRef(filters.length)

  return (
    <ScrollView
      ref={scrollRef}
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="always"
      contentContainerStyle={styles.filterBar}
      onContentSizeChange={() => {
        if (filters.length > countRef.current) scrollRef.current?.scrollToEnd({ animated: true })
        countRef.current = filters.length
      }}
      accessibilityLabel="Search filters"
    >
      <Pressable
        onPress={onAdd}
        accessibilityRole="button"
        accessibilityLabel="Add a filter"
        style={({ pressed }) => [
          styles.addFilter,
          {
            backgroundColor: pressed ? colors.backgroundSelected : 'transparent',
            borderColor: colors.inputBorder,
          },
        ]}
      >
        <Icon name="add" size={18} color={colors.chatLink} />
        <Text style={[styles.addFilterText, { color: colors.text }]}>Filter</Text>
      </Pressable>
      {filters.map((filter, index) => (
        <FilterChip
          key={`${filter.negated ? '!' : ''}${filter.key}:${filter.value}`}
          filter={filter}
          label={describeChatSearchFilter(filter, channels)}
          accessibilityLabel={describeChatSearchFilterForAccessibility(filter, channels)}
          channel={
            filter.key === 'in'
              ? (channelInfo.get(resolveChannelSearchLogin(filter.value, channels)) ?? null)
              : null
          }
          colors={colors}
          onOpenMenu={(anchor) => onOpenMenu(index, anchor)}
          onRemove={() => onRemove(index)}
        />
      ))}
    </ScrollView>
  )
}

function FilterChip({
  filter,
  label,
  accessibilityLabel,
  channel,
  colors,
  onOpenMenu,
  onRemove,
}: {
  filter: ChatSearchFilter
  label: string
  accessibilityLabel: string
  channel: ChatSearchChannel | null
  colors: ThemeColors
  onOpenMenu: (anchor: MenuAnchor) => void
  onRemove: () => void
}) {
  const ref = useRef<ViewInstance>(null)
  const { negated } = filter
  const tint = negated ? colors.destructive : colors.chatLink

  const openMenu = () => {
    const view = ref.current
    if (!view) return
    view.measureInWindow((x, y, width, height) => onOpenMenu({ x, y, width, height }))
  }

  return (
    <View
      ref={ref}
      collapsable={false}
      style={[
        styles.chip,
        {
          backgroundColor: negated ? `${colors.destructive}1A` : `${colors.primary}1F`,
          borderColor: negated ? `${colors.destructive}66` : `${colors.chatLink}59`,
        },
      ]}
    >
      <Pressable
        onPress={openMenu}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint="Opens options for this filter"
        style={({ pressed }) => [styles.chipBody, pressed && { opacity: PressedOpacity.icon }]}
      >
        {filterLeading(filter, channel, tint)}
        <Text
          style={[styles.chipText, { color: negated ? colors.destructive : colors.text }]}
          numberOfLines={1}
        >
          {negated ? <Text style={styles.negation}>-</Text> : null}
          {label}
        </Text>
      </Pressable>
      <Pressable
        onPress={onRemove}
        hitSlop={{ top: 6, bottom: 6, right: 6 }}
        accessibilityRole="button"
        accessibilityLabel={`Remove filter: ${accessibilityLabel}`}
        style={({ pressed }) => [styles.chipRemove, pressed && { opacity: PressedOpacity.icon }]}
      >
        <Icon name="close" size={14} color={colors.textSecondary} />
      </Pressable>
    </View>
  )
}

function FilterChipMenu({
  anchor,
  filter,
  onToggle,
  onRemove,
  onClose,
}: {
  anchor: MenuAnchor
  filter: ChatSearchFilter
  onToggle: () => void
  onRemove: () => void
  onClose: () => void
}) {
  const window = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const [menuHeight, setMenuHeight] = useState(0)

  const above = anchor.y - MENU_GAP - menuHeight
  const top =
    above >= insets.top + MENU_EDGE
      ? above
      : Math.min(
          anchor.y + anchor.height + MENU_GAP,
          window.height - insets.bottom - MENU_EDGE - menuHeight,
        )
  const left = Math.max(
    MENU_EDGE,
    Math.min(anchor.x, window.width - POPOVER_MENU_WIDTH - MENU_EDGE),
  )

  return (
    <PopoverMenu
      position={{ top, left }}
      measured={menuHeight > 0}
      onLayout={(event: LayoutChangeEvent) => setMenuHeight(event.nativeEvent.layout.height)}
      onClose={onClose}
    >
      <PopoverMenuRow
        icon={filter.negated ? 'check' : 'ban'}
        label={filter.negated ? 'Only show these' : 'Hide these instead'}
        onPress={onToggle}
      />
      <PopoverMenuDivider />
      <PopoverMenuRow icon="delete" label="Remove filter" destructive onPress={onRemove} />
    </PopoverMenu>
  )
}

function KeyboardSuggestionList(props: Parameters<typeof SuggestionList>[0]) {
  const keyboardVisible = useKeyboardState((state) => state.isVisible)
  return keyboardVisible ? <SuggestionList {...props} /> : null
}

function SuggestionList({
  suggestions,
  colors,
  onPick,
}: {
  suggestions: ChatSearchSuggestion[]
  colors: ThemeColors
  onPick: (suggestion: ChatSearchSuggestion) => void
}) {
  return (
    <View style={[styles.card, { backgroundColor: colors.backgroundElement }]}>
      <ScrollView
        style={styles.cardList}
        keyboardShouldPersistTaps="always"
        nestedScrollEnabled
        accessibilityRole="list"
        accessibilityLabel="Search suggestions"
      >
        {suggestions.map((suggestion) => (
          <Pressable
            key={suggestion.id}
            onPress={() => onPick(suggestion)}
            accessibilityRole="button"
            accessibilityLabel={suggestionLabel(suggestion)}
            android_ripple={{ color: colors.backgroundSelected }}
            style={({ pressed }) => [
              styles.suggestionRow,
              pressed && { backgroundColor: colors.backgroundSelected },
            ]}
          >
            <SuggestionContent suggestion={suggestion} colors={colors} />
          </Pressable>
        ))}
      </ScrollView>
    </View>
  )
}

function suggestionLabel(suggestion: ChatSearchSuggestion) {
  const not = suggestion.negated ? 'Not ' : ''
  switch (suggestion.kind) {
    case 'filter':
      return `${suggestion.insert} ${suggestion.description}`
    case 'channel':
      return suggestion.channel
        ? `${not}in ${suggestion.channel.displayName}`
        : `${not}in all channels`
    case 'user':
      return `${not}from ${suggestion.user.displayName}`
    case 'value':
      return `${not}${suggestion.label}`
  }
}

function SuggestionLines({
  name,
  detail,
  leading,
  negated,
  colors,
}: {
  name: string
  detail: string | null
  leading?: ReactNode
  negated: boolean
  colors: ThemeColors
}) {
  return (
    <>
      <View style={styles.suggestionLeading}>{leading}</View>
      <View style={styles.suggestionText}>
        <Text
          style={[styles.suggestionName, { color: negated ? colors.destructive : colors.text }]}
          numberOfLines={1}
        >
          {negated ? <Text style={styles.negation}>-</Text> : null}
          {name}
        </Text>
        {detail ? (
          <Text
            style={[styles.suggestionDetail, { color: colors.textSecondary }]}
            numberOfLines={1}
          >
            {detail}
          </Text>
        ) : null}
      </View>
    </>
  )
}

function SuggestionContent({
  suggestion,
  colors,
}: {
  suggestion: ChatSearchSuggestion
  colors: ThemeColors
}) {
  const iconColor = suggestion.negated ? colors.destructive : colors.textSecondary
  switch (suggestion.kind) {
    case 'filter':
      return (
        <SuggestionLines
          name={suggestion.insert}
          detail={suggestion.description}
          leading={<Icon name="filter" size={18} color={iconColor} />}
          negated={false}
          colors={colors}
        />
      )
    case 'channel':
      return suggestion.channel ? (
        <SuggestionLines
          name={suggestion.channel.displayName}
          detail={suggestion.insert}
          leading={
            <ChannelAvatar
              login={suggestion.channel.login}
              uri={suggestion.channel.profileImageUrl}
              size={28}
            />
          }
          negated={suggestion.negated}
          colors={colors}
        />
      ) : (
        <SuggestionLines
          name="All channels"
          detail={suggestion.insert}
          leading={<Icon name="users" size={20} color={iconColor} />}
          negated={suggestion.negated}
          colors={colors}
        />
      )
    case 'user':
      return (
        <SuggestionLines
          name={`@${suggestion.user.displayName}`}
          detail={suggestion.insert}
          leading={<Icon name="avatar" size={20} color={iconColor} />}
          negated={suggestion.negated}
          colors={colors}
        />
      )
    case 'value': {
      const icon =
        (suggestion.key === 'role' ? ROLE_ICONS : HAS_ICONS)[suggestion.value] ?? 'filter'
      return (
        <SuggestionLines
          name={suggestion.label}
          detail={suggestion.insert}
          leading={<Icon name={icon} size={20} color={iconColor} />}
          negated={suggestion.negated}
          colors={colors}
        />
      )
    }
  }
}

const SearchResultRow = memo(function SearchResultRow({
  result,
  channel,
  striped,
  colors,
  onPress,
  onUserPress,
  onEmotePress,
}: {
  result: ChatSearchResult
  channel: SourceChannel | null
  striped: boolean
  colors: ThemeColors
  onPress: (result: ChatSearchResult) => void
  onUserPress: (target: UserCardTarget, channel: string) => void
  onEmotePress: (stack: EmoteStack) => void
}) {
  const userPress = useCallback(
    (target: UserCardTarget) => onUserPress(target, result.channel),
    [onUserPress, result.channel],
  )

  return (
    <Pressable
      onPress={() => onPress(result)}
      accessibilityRole="button"
      accessibilityHint="Jumps to this message in chat"
      android_ripple={{ color: colors.backgroundSelected }}
      style={({ pressed }) => pressed && { backgroundColor: colors.backgroundSelected }}
    >
      <RowChannelContext.Provider value={channel}>
        <ChatRowBody
          row={result.row}
          colors={colors}
          striped={striped}
          onUserPress={userPress}
          onEmotePress={onEmotePress}
        />
      </RowChannelContext.Provider>
    </Pressable>
  )
})

function SearchIntro({
  colors,
  onAdd,
}: {
  colors: ThemeColors
  onAdd: (filter: ChatSearchFilter) => void
}) {
  const code = { color: colors.chatLink, fontFamily: Fonts.semiBold }
  return (
    <ScrollView
      contentContainerStyle={styles.intro}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      <View style={styles.introIcon}>
        <ExpressiveShape shape="cookie9" size={72} color={colors.primaryContainer}>
          <Icon name="search" size={28} color={colors.onPrimaryContainer} />
        </ExpressiveShape>
      </View>
      <Text style={[styles.introTitle, { color: colors.text }]}>Search chat</Text>
      <Text style={[styles.introText, { color: colors.textSecondary }]}>
        Find messages loaded in your channels. Narrow it down with filters like{' '}
        <Text style={code}>from:user</Text> or <Text style={code}>has:link</Text>, or put a{' '}
        <Text style={code}>!</Text> at the start to exclude that filter.
      </Text>
      <View style={styles.quickFilters}>
        {QUICK_FILTERS.map((quick) => (
          <Pressable
            key={quick.label}
            onPress={() => onAdd(quick.filter)}
            accessibilityRole="button"
            accessibilityLabel={`Filter to ${quick.label.toLowerCase()}`}
            style={({ pressed }) => [
              styles.quickFilter,
              {
                backgroundColor: pressed ? colors.backgroundSelected : 'transparent',
                borderColor: colors.inputBorder,
              },
            ]}
          >
            <Icon name={quick.icon} size={18} color={colors.chatLink} />
            <Text style={[styles.quickFilterText, { color: colors.text }]}>{quick.label}</Text>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  header: {
    borderBottomWidth: 1,
  },
  headerRow: {
    height: TOP_BAR_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
  },
  titleInset: {
    width: Spacing.four,
  },
  slot: {
    width: SIDEBAR_RAIL_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Spacing.two + 2,
  },
  title: {
    flexShrink: 1,
    fontSize: 20,
    fontFamily: Fonts.bold,
  },
  count: {
    fontSize: 14,
    fontFamily: Fonts.medium,
    fontVariant: ['tabular-nums'],
  },
  body: {
    flex: 1,
  },
  resultsContent: {
    paddingVertical: Spacing.one,
  },
  bar: {
    paddingTop: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Spacing.two,
  },
  filterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two - 2,
    paddingHorizontal: Spacing.three - 4,
  },
  addFilter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one + 2,
    height: CHIP_HEIGHT,
    paddingLeft: Spacing.two,
    paddingRight: Spacing.three - 4,
    borderRadius: Shape.small,
    borderWidth: 1,
  },
  addFilterText: {
    fontSize: 13,
    fontFamily: Fonts.semiBold,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    height: CHIP_HEIGHT,
    maxWidth: 240,
    borderRadius: Shape.small,
    borderWidth: 1,
  },
  chipBody: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one + 2,
    height: '100%',
    paddingLeft: Spacing.one + 2,
    paddingRight: Spacing.one,
  },
  chipText: {
    flexShrink: 1,
    fontSize: 13,
    fontFamily: Fonts.medium,
  },
  negation: {
    fontFamily: Fonts.bold,
  },
  chipRemove: {
    height: '100%',
    justifyContent: 'center',
    paddingLeft: Spacing.one,
    paddingRight: Spacing.two + 2,
  },
  fieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginHorizontal: Spacing.three - 4,
  },
  fieldButton: {
    width: FIELD_HEIGHT,
    height: FIELD_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  field: {
    flex: 1,
    height: FIELD_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three - 4,
    paddingLeft: Spacing.three,
    paddingRight: Spacing.one,
    borderRadius: FIELD_HEIGHT / 2,
  },
  input: {
    flex: 1,
    height: '100%',
    paddingVertical: 0,
    fontSize: 15,
    lineHeight: 20,
    fontFamily: Fonts.regular,
  },
  clear: {
    width: 44,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    marginHorizontal: Spacing.three - 4,
    borderRadius: Shape.large,
    paddingVertical: Spacing.one,
    overflow: 'hidden',
  },
  cardList: {
    maxHeight: 208,
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three - 4,
    paddingHorizontal: Spacing.three - 4,
    paddingVertical: 7,
  },
  suggestionLeading: {
    width: 28,
    alignItems: 'center',
  },
  suggestionText: {
    flex: 1,
    gap: 1,
  },
  suggestionName: {
    fontSize: 14,
    fontFamily: Fonts.semiBold,
  },
  suggestionDetail: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: Fonts.regular,
  },
  intro: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.four,
    gap: Spacing.two,
  },
  introIcon: {
    marginBottom: Spacing.two,
  },
  introTitle: {
    fontSize: 18,
    fontFamily: Fonts.bold,
    textAlign: 'center',
  },
  introText: {
    maxWidth: 360,
    fontSize: 14,
    lineHeight: 20,
    fontFamily: Fonts.regular,
    textAlign: 'center',
  },
  quickFilters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: Spacing.two - 2,
    maxWidth: 420,
    marginTop: Spacing.two,
  },
  quickFilter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one + 2,
    height: CHIP_HEIGHT,
    paddingLeft: Spacing.two,
    paddingRight: Spacing.three - 4,
    borderRadius: Shape.small,
    borderWidth: 1,
  },
  quickFilterText: {
    fontSize: 13,
    fontFamily: Fonts.medium,
  },
})
