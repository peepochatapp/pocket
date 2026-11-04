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
  View,
  type TextStyle,
} from 'react-native'
import { useKeyboardState, useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller'
import Animated, { Easing, SlideInRight, SlideOutRight, useAnimatedStyle } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { EmoteCardSheet } from '@/components/cards/emote-card-sheet'
import { UserCardSheet } from '@/components/cards/user-card-sheet'
import { formatTimestamp, useChatDisplay } from '@/components/chat/chat-display'
import { badgeList, highlightText, renderInline, type TextHighlight } from '@/components/chat/chat-message-row'
import { ChannelAvatar } from '@/components/chrome/channel-avatar'
import { SIDEBAR_RAIL_WIDTH, TOP_BAR_BUTTON_SIZE, TOP_BAR_HEIGHT } from '@/components/chrome/constants'
import { Icon, type IconName } from '@/components/ui/icon'
import { Fonts, Radius, Spacing, type ThemeColors } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useTheme } from '@/hooks/use-theme'
import { chatStore, type ChatRow } from '@/lib/chat/chat-store'
import { userTargetFromMessage, type UserCardTarget } from '@/lib/chat/user-card'
import { readableUsernameColor } from '@/lib/chat/username-color'
import type { EmoteEntry } from '@/lib/emotes/emotes'
import {
  CHAT_SEARCH_FILTER_KEYS,
  collectRecentSearchUsers,
  describeChatSearchFilter,
  FILTER_DESCRIPTIONS,
  getChatSearchSuggestions,
  getChatSearchTokenAtCursor,
  isAllChannelsSearchValue,
  isChatSearchQueryActive,
  keywordHighlightPattern,
  parseChatSearchQuery,
  replaceChatSearchToken,
  resolveChannelSearchLogin,
  resolveSearchChannelLogins,
  searchChatRows,
  serializeChatSearchQuery,
  splitCommittedSearchQuery,
  type ChatSearchChannel,
  type ChatSearchFilter,
  type ChatSearchResult,
  type ChatSearchSuggestion,
} from '@/lib/search/chat-search'
import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'

const OPEN = SlideInRight.duration(260).easing(Easing.out(Easing.cubic))
const CLOSE = SlideOutRight.duration(200).easing(Easing.in(Easing.cubic))

type ChannelRows = { channel: string; rows: readonly ChatRow[] }

const EMPTY_CHANNEL_ROWS: ChannelRows[] = []
// Same height as the chat composer's field.
const FIELD_HEIGHT = 42

/** How the search was opened. A new `id` re-applies it. */
export type SearchRequest = {
  id: number
  /** Opened from a channel's menu: search just that channel. Null for the global search. */
  channel: string | null
  /** Opened from a user card: that user's messages in `channel`. */
  user?: string | null
}

const EMPTY_ROWS: readonly ChatRow[] = []

/**
 * Each channel's rows as they were when the screen opened. Chat keeps moving
 * underneath, but results hold still until search is closed and reopened.
 */
function useSearchRows(scope: string[], allLogins: string[], visible: boolean): ChannelRows[] {
  const [snapshot, setSnapshot] = useState<ReadonlyMap<string, readonly ChatRow[]> | null>(null)
  if (visible && !snapshot) {
    setSnapshot(new Map(allLogins.map((login) => [login, chatStore.getRows(login)])))
  } else if (!visible && snapshot) {
    setSnapshot(null)
  }

  const key = scope.join('\0')
  return useMemo(() => {
    if (!snapshot || !key) return EMPTY_CHANNEL_ROWS
    return key.split('\0').map((channel) => ({ channel, rows: snapshot.get(channel) ?? EMPTY_ROWS }))
  }, [key, snapshot])
}

function useKeyboardInset(bottomInset: number) {
  const { height } = useReanimatedKeyboardAnimation()
  return useAnimatedStyle(() => {
    const keyboard = -height.get()
    // The bar pads for the nav bar itself, so only add what the keyboard covers beyond it.
    return { paddingBottom: keyboard > 0 ? Math.max(keyboard - bottomInset + 6, 0) : 0 }
  })
}

/**
 * Searches loaded chat across channels, with Peepochat's `in:`, `from:`,
 * `role:` and `has:` filters. Finished filters turn into chips; tapping a
 * result jumps to it in chat. Stays mounted while hidden so the last search
 * is still there after a jump.
 */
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
  const display = useChatDisplay()
  const { channels } = usePeepochat()
  const [filters, setFilters] = useState<ChatSearchFilter[]>([])
  const [remainder, setRemainder] = useState('')
  const [cursor, setCursor] = useState(0)
  const [focused, setFocused] = useState(false)
  const [appliedRequest, setAppliedRequest] = useState<number | null>(null)
  const [userCard, setUserCard] = useState<{ target: UserCardTarget; channel: string } | null>(null)
  const [emoteCard, setEmoteCard] = useState<EmoteEntry | null>(null)
  const inputRef = useRef<TextInput>(null)

  const knownChannels = useMemo<ChatSearchChannel[]>(
    () =>
      channels.map((channel) => ({
        login: normalizeChannelLogin(channel.login),
        displayName: channel.displayName || channel.login,
        profileImageUrl: channel.profileImageUrl,
      })),
    [channels]
  )

  // Opened from a channel: search that channel. Reopening on the same one keeps the search.
  // Opened from a user card: always start a fresh search for that user.
  if (request && request.id !== appliedRequest) {
    setAppliedRequest(request.id)
    const channel = request.channel ? normalizeChannelLogin(request.channel) : null
    if (channel && request.user) {
      setFilters([
        { key: 'in', value: channel },
        { key: 'from', value: request.user },
      ])
      setRemainder('')
      setCursor(0)
    } else if (channel) {
      const scoped = filters.filter((filter) => filter.key === 'in')
      const sameScope =
        scoped.length === 1 &&
        !isAllChannelsSearchValue(scoped[0]!.value) &&
        resolveChannelSearchLogin(scoped[0]!.value, knownChannels) === channel
      if (!sameScope) {
        setFilters([{ key: 'in', value: channel }])
        setRemainder('')
        setCursor(0)
      }
    }
    setUserCard(null)
    setEmoteCard(null)
  }

  const query = serializeChatSearchQuery(filters, remainder)
  const parsed = useMemo(() => parseChatSearchQuery(query), [query])
  const hasQuery = isChatSearchQueryActive(parsed)
  const scopeLogins = useMemo(() => resolveSearchChannelLogins(parsed, knownChannels), [knownChannels, parsed])
  const allLogins = useMemo(() => knownChannels.map((channel) => channel.login), [knownChannels])
  const channelRows = useSearchRows(scopeLogins, allLogins, visible)

  const token = useMemo(
    () => getChatSearchTokenAtCursor(remainder, Math.min(cursor, remainder.length)),
    [cursor, remainder]
  )
  const wantsUsers = token.text.toLowerCase().startsWith('from:')
  const users = useMemo(
    () => (wantsUsers ? collectRecentSearchUsers(channelRows, display.blocked) : []),
    [channelRows, display.blocked, wantsUsers]
  )
  const suggestions = useMemo(
    () => getChatSearchSuggestions({ token, channels: knownChannels, users }),
    [knownChannels, token, users]
  )

  // Typing stays responsive while long histories are searched.
  const searchedQuery = useDeferredValue(parsed)
  const searchedHasQuery = isChatSearchQueryActive(searchedQuery)
  const results = useMemo(
    () =>
      searchChatRows(channelRows, searchedQuery, {
        includeDeleted: display.deletedMessages !== 'remove',
        nicknames: display.nicknames,
        isHiddenUser: display.blocked,
      }),
    [channelRows, display.blocked, display.deletedMessages, display.nicknames, searchedQuery]
  )

  const highlightPattern = useMemo(() => keywordHighlightPattern(searchedQuery), [searchedQuery])
  const highlight = useMemo<TextHighlight | null>(
    () =>
      highlightPattern
        ? {
            pattern: highlightPattern,
            style: { backgroundColor: `${colors.primary}59`, color: colors.text } satisfies TextStyle,
          }
        : null,
    [colors.primary, colors.text, highlightPattern]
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
    const split = splitCommittedSearchQuery(text)
    if (split.filters.length > 0) {
      setFilters((current) => [...current, ...split.filters])
      setRemainder(split.remainder)
      setCursor(split.remainder.length)
      return
    }
    setRemainder(text)
    setCursor(nextCursor)
  }, [])

  const handleChangeText = (text: string) => {
    // Typing at the end is by far the usual case; selection changes correct anything else.
    const atEnd = cursor >= remainder.length
    applyText(text, atEnd ? text.length : Math.min(cursor, text.length))
  }

  const applySuggestion = (suggestion: ChatSearchSuggestion) => {
    const next = replaceChatSearchToken(remainder, token, suggestion.insert)
    applyText(next.query, next.cursor)
    inputRef.current?.focus()
  }

  const insertFilter = (insert: string) => {
    const next = replaceChatSearchToken(remainder, getChatSearchTokenAtCursor(remainder, remainder.length), insert)
    applyText(next.query, next.cursor)
    inputRef.current?.focus()
  }

  const removeFilter = (index: number) => {
    setFilters((current) => current.filter((_, i) => i !== index))
  }

  const clearSearch = () => {
    setFilters([])
    setRemainder('')
    setCursor(0)
    inputRef.current?.focus()
  }

  // The keyboard's search key finishes a half-typed filter, else just puts the keyboard away.
  const handleSubmit = () => {
    const colon = token.text.indexOf(':')
    if (colon > 0 && colon < token.text.length - 1) {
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
    [onJump]
  )

  const handleUserPress = useCallback(
    (target: UserCardTarget, channel: string) => setUserCard({ target, channel }),
    []
  )

  const renderItem = useCallback(
    ({ item, index }: { item: ChatSearchResult; index: number }) => (
      <SearchResultRow
        result={item}
        striped={display.alternatingRows && index % 2 === 1}
        channel={channelInfo.get(item.channel) ?? null}
        colors={colors}
        highlight={highlight}
        onPress={handleJump}
        onUserPress={handleUserPress}
        onEmotePress={setEmoteCard}
      />
    ),
    [channelInfo, colors, display.alternatingRows, handleJump, handleUserPress, highlight]
  )

  if (!visible) return null

  // Only while typing; the intro already lists the filters when there's no query.
  const showSuggestions = focused && suggestions.length > 0 && (hasQuery || remainder.length > 0)

  return (
    <Animated.View entering={OPEN} exiting={CLOSE} style={[styles.overlay, { backgroundColor: colors.chatBackground }]}>
      <View
        style={[styles.header, { backgroundColor: colors.sidebar, borderBottomColor: colors.divider, paddingTop: insets.top }]}>
        <View style={styles.headerRow}>
          <View style={styles.titleInset} />
          <View style={styles.titleRow}>
            <Text style={[styles.title, { color: colors.text }]} numberOfLines={1} accessibilityRole="header">
              Search
            </Text>
            {searchedHasQuery ? (
              <Text style={[styles.count, { color: colors.textSecondary }]} accessibilityLiveRegion="polite">
                {results.length.toLocaleString()} {results.length === 1 ? 'result' : 'results'}
              </Text>
            ) : null}
          </View>
          <View style={styles.slot}>
            <HeaderButton icon="close" label="Close search" onPress={onClose} />
          </View>
        </View>
      </View>

      <KeyboardInsetView bottomInset={insets.bottom}>
        <View style={styles.body}>
          {results.length > 0 ? (
            <FlatList
              data={results}
              keyExtractor={resultKey}
              renderItem={renderItem}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
              initialNumToRender={16}
              maxToRenderPerBatch={12}
              windowSize={9}
              indicatorStyle="white"
            />
          ) : (
            <EmptyState
              hasQuery={searchedHasQuery}
              noChannel={scopeLogins.length === 0}
              colors={colors}
              onInsert={insertFilter}
            />
          )}
        </View>

        {/* Laid out like the chat composer: suggestions stack above the field. */}
        <View
          style={[
            styles.bar,
            {
              borderTopColor: colors.divider,
              backgroundColor: colors.background,
              paddingBottom: Math.max(insets.bottom, Spacing.two) + Spacing.one,
            },
          ]}>
          {showSuggestions ? (
            <KeyboardSuggestionList suggestions={suggestions} colors={colors} onPick={applySuggestion} />
          ) : null}
          <Pressable
            onPress={() => inputRef.current?.focus()}
            style={[styles.field, { borderColor: colors.inputBorder }]}>
            {filters.map((filter, index) => (
              <FilterChip
                key={`${filter.key}:${filter.value}:${index}`}
                filter={filter}
                label={describeChatSearchFilter(filter, knownChannels)}
                channel={
                  filter.key === 'in'
                    ? (channelInfo.get(resolveChannelSearchLogin(filter.value, knownChannels)) ?? null)
                    : null
                }
                colors={colors}
                onRemove={() => removeFilter(index)}
              />
            ))}
            <TextInput
              ref={inputRef}
              value={remainder}
              onChangeText={handleChangeText}
              onSelectionChange={(event) => setCursor(event.nativeEvent.selection.end)}
              onKeyPress={(event) => {
                if (event.nativeEvent.key === 'Backspace' && remainder.length === 0 && filters.length > 0) {
                  setFilters((current) => current.slice(0, -1))
                }
              }}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onSubmitEditing={handleSubmit}
              submitBehavior="submit"
              autoFocus={remainder.length === 0}
              placeholder={filters.length === 0 ? 'Search messages or add filters' : 'Add keywords'}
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
                onPress={clearSearch}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                style={({ pressed }) => [styles.clear, pressed && { opacity: 0.6 }]}>
                <Icon name="close" size={18} color={colors.textSecondary} />
              </Pressable>
            ) : null}
          </Pressable>
        </View>
      </KeyboardInsetView>

      <UserCardSheet
        target={userCard?.target ?? null}
        channelLogin={userCard?.channel ?? ''}
        onClose={() => setUserCard(null)}
      />
      <EmoteCardSheet emote={emoteCard} onClose={() => setEmoteCard(null)} />
    </Animated.View>
  )
}

function resultKey(result: ChatSearchResult) {
  return `${result.channel}:${result.row.id}`
}

function HeaderButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const colors = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [
        styles.headerButton,
        {
          backgroundColor: pressed ? colors.backgroundSelected : colors.chromeButton,
          borderColor: colors.chromeButtonBorder,
        },
      ]}>
      <Icon name={icon} size={22} color={colors.text} />
    </Pressable>
  )
}

/** A committed filter inside the field. Tap to remove it. */
function FilterChip({
  filter,
  label,
  channel,
  colors,
  onRemove,
}: {
  filter: ChatSearchFilter
  label: string
  channel: ChatSearchChannel | null
  colors: ThemeColors
  onRemove: () => void
}) {
  return (
    <Pressable
      onPress={onRemove}
      hitSlop={{ top: 4, bottom: 4 }}
      accessibilityRole="button"
      accessibilityLabel={`Remove ${filter.key} filter ${label}`}
      style={({ pressed }) => [
        styles.filterChip,
        { backgroundColor: pressed ? colors.backgroundSelected : colors.backgroundElement, borderColor: colors.chatLink },
      ]}>
      {channel ? <ChannelAvatar login={channel.login} uri={channel.profileImageUrl} size={18} /> : null}
      <Text style={[styles.filterChipText, { color: colors.text }]} numberOfLines={1}>
        <Text style={{ color: colors.chatLink }}>{filter.key}:</Text>
        {label}
      </Text>
      <Icon name="close" size={13} color={colors.textSecondary} />
    </Pressable>
  )
}

// Keyboard hooks live below the screen so the hidden screen doesn't follow the keyboard.
function KeyboardInsetView({ bottomInset, children }: { bottomInset: number; children: ReactNode }) {
  const keyboardInset = useKeyboardInset(bottomInset)
  return <Animated.View style={[styles.body, keyboardInset]}>{children}</Animated.View>
}

/** Only while the keyboard is up. */
function KeyboardSuggestionList(props: Parameters<typeof SuggestionList>[0]) {
  const keyboardVisible = useKeyboardState((state) => state.isVisible)
  return keyboardVisible ? <SuggestionList {...props} /> : null
}

/** Floats above the keyboard, styled like the composer's command and emote lists. */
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
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
      <ScrollView
        style={styles.cardList}
        keyboardShouldPersistTaps="always"
        nestedScrollEnabled
        accessibilityRole="list"
        accessibilityLabel="Search suggestions">
        {suggestions.map((suggestion) => (
          <Pressable
            key={suggestion.id}
            onPress={() => onPick(suggestion)}
            accessibilityRole="button"
            accessibilityLabel={suggestionLabel(suggestion)}
            android_ripple={{ color: colors.backgroundSelected }}
            style={({ pressed }) => [styles.suggestionRow, pressed && { backgroundColor: colors.backgroundElement }]}>
            <SuggestionContent suggestion={suggestion} colors={colors} />
          </Pressable>
        ))}
      </ScrollView>
    </View>
  )
}

function suggestionLabel(suggestion: ChatSearchSuggestion) {
  switch (suggestion.kind) {
    case 'filter':
      return `${suggestion.insert} ${suggestion.description}`
    case 'channel':
      return suggestion.channel ? `In ${suggestion.channel.displayName}` : 'In all channels'
    case 'user':
      return `From ${suggestion.user.displayName}`
    case 'value':
      return suggestion.label
  }
}

/** A name on top and a detail line under it, with an avatar or icon in front where there is one. */
function SuggestionLines({
  name,
  detail,
  leading,
  colors,
}: {
  name: string
  detail: string | null
  leading?: ReactNode
  colors: ThemeColors
}) {
  return (
    <>
      {leading ? <View style={styles.suggestionLeading}>{leading}</View> : null}
      <View style={styles.suggestionText}>
        <Text style={[styles.suggestionName, { color: colors.text }]} numberOfLines={1}>
          {name}
        </Text>
        {detail ? (
          <Text style={[styles.suggestionDetail, { color: colors.textSecondary }]} numberOfLines={1}>
            {detail}
          </Text>
        ) : null}
      </View>
    </>
  )
}

function SuggestionContent({ suggestion, colors }: { suggestion: ChatSearchSuggestion; colors: ThemeColors }) {
  switch (suggestion.kind) {
    case 'filter':
      return <SuggestionLines name={suggestion.insert} detail={suggestion.description} colors={colors} />
    case 'channel':
      return suggestion.channel ? (
        <SuggestionLines
          name={suggestion.channel.displayName}
          detail={suggestion.insert}
          leading={<ChannelAvatar login={suggestion.channel.login} uri={suggestion.channel.profileImageUrl} size={28} />}
          colors={colors}
        />
      ) : (
        <SuggestionLines
          name="All channels"
          detail={suggestion.insert}
          leading={<Icon name="users" size={20} color={colors.textSecondary} />}
          colors={colors}
        />
      )
    case 'user':
      return <SuggestionLines name={`@${suggestion.user.displayName}`} detail={suggestion.insert} colors={colors} />
    case 'value':
      return <SuggestionLines name={suggestion.label} detail={suggestion.insert} colors={colors} />
  }
}

/** One result: where and when on top, then the message as it reads in chat. Tap to jump to it. */
const SearchResultRow = memo(function SearchResultRow({
  result,
  striped,
  channel,
  colors,
  highlight,
  onPress,
  onUserPress,
  onEmotePress,
}: {
  result: ChatSearchResult
  striped: boolean
  channel: ChatSearchChannel | null
  colors: ThemeColors
  highlight: TextHighlight | null
  onPress: (result: ChatSearchResult) => void
  onUserPress: (target: UserCardTarget, channel: string) => void
  onEmotePress: (emote: EmoteEntry) => void
}) {
  const display = useChatDisplay()
  const { row } = result
  const { message } = row
  const nameColor = readableUsernameColor(message.color, message.userName, colors.chatBackground)
  const name = display.nicknames.get(message.userName.toLowerCase()) ?? message.displayName
  const time = formatTimestamp(message.receivedAt, display.timestampFormat === 'none' ? '24-hour' : display.timestampFormat)
  const isAction = message.flags.isAction
  const userPress = useCallback(
    (target: UserCardTarget) => onUserPress(target, result.channel),
    [onUserPress, result.channel]
  )

  return (
    <Pressable
      onPress={() => onPress(result)}
      accessibilityRole="button"
      accessibilityHint="Jumps to this message in chat"
      android_ripple={{ color: colors.backgroundSelected }}
      style={({ pressed }) => [
        styles.result,
        { borderBottomColor: colors.divider },
        striped && { backgroundColor: colors.chatRowAlt },
        pressed && { backgroundColor: colors.backgroundSelected },
      ]}>
      <View style={styles.resultMeta}>
        <ChannelAvatar login={result.channel} uri={channel?.profileImageUrl} size={18} />
        <Text style={[styles.resultChannel, { color: colors.textSecondary }]} numberOfLines={1}>
          {channel?.displayName ?? result.channel}
        </Text>
        <Text style={[styles.resultTime, { color: colors.chatTimestamp }]}>{time}</Text>
        <Icon name="chevronRight" size={14} color={colors.chatTimestamp} />
      </View>
      <Text
        style={[
          display.fonts.regular,
          { fontSize: display.fontSize, color: isAction ? nameColor : colors.chatMessage },
          isAction && styles.italic,
          row.deleted && styles.deleted,
        ]}>
        {badgeList(row, display, colors)}
        <Text
          style={[display.fonts.bold, { color: nameColor }]}
          onPress={() => userPress(userTargetFromMessage(message))}
          suppressHighlighting>
          {highlightText(name, highlight)}
        </Text>
        {isAction ? ' ' : <Text style={{ color: colors.chatColon }}>: </Text>}
        <Text style={row.deleted && styles.struck}>
          {renderInline(row.tokens, colors, {
            onUserPress: userPress,
            onEmotePress,
            highlight,
            fonts: display.fonts,
          })}
        </Text>
      </Text>
    </Pressable>
  )
})

function EmptyState({
  hasQuery,
  noChannel,
  colors,
  onInsert,
}: {
  hasQuery: boolean
  noChannel: boolean
  colors: ThemeColors
  onInsert: (insert: string) => void
}) {
  if (hasQuery) {
    return (
      <View style={styles.empty}>
        <View style={[styles.emptyIcon, { backgroundColor: colors.backgroundElement }]}>
          <Icon name="search" size={20} color={colors.textSecondary} />
        </View>
        <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
          {noChannel ? 'No channel matches that in: filter.' : 'No messages found.'}
        </Text>
      </View>
    )
  }

  return (
    <ScrollView contentContainerStyle={styles.intro} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
      <Text style={[styles.introTitle, { color: colors.text }]}>Search messages</Text>
      <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
        Searches messages currently loaded in chat. Narrow it down with filters:
      </Text>
      <View style={styles.filterList}>
        {CHAT_SEARCH_FILTER_KEYS.map((key) => (
          <Pressable
            key={key}
            onPress={() => onInsert(`${key}:`)}
            accessibilityRole="button"
            accessibilityLabel={`Add ${key} filter, ${FILTER_DESCRIPTIONS[key]}`}
            android_ripple={{ color: colors.backgroundSelected }}
            style={({ pressed }) => [
              styles.filterRow,
              { backgroundColor: pressed ? colors.backgroundSelected : colors.backgroundElement },
            ]}>
            <Text style={[styles.filterKey, { color: colors.chatLink }]}>{key}:</Text>
            <Text style={[styles.filterDescription, { color: colors.text }]} numberOfLines={1}>
              {FILTER_DESCRIPTIONS[key]}
            </Text>
            <Icon name="add" size={18} color={colors.textSecondary} />
          </Pressable>
        ))}
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 10,
    elevation: 10,
  },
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
  headerButton: {
    width: TOP_BAR_BUTTON_SIZE,
    height: TOP_BAR_BUTTON_SIZE,
    borderRadius: TOP_BAR_BUTTON_SIZE / 2,
    borderWidth: 1,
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
  bar: {
    paddingHorizontal: Spacing.three - 4,
    paddingTop: Spacing.two + 2,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Spacing.two,
  },
  field: {
    minHeight: FIELD_HEIGHT,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.one + 2,
    paddingLeft: Spacing.one + 2,
    paddingVertical: Spacing.one + 1,
    borderWidth: 1,
    borderRadius: Radius.md,
  },
  input: {
    flexGrow: 1,
    flexBasis: 120,
    minHeight: FIELD_HEIGHT - 12,
    paddingVertical: 0,
    paddingHorizontal: Spacing.one + 2,
    fontSize: 15,
    lineHeight: 20,
    fontFamily: Fonts.regular,
  },
  clear: {
    width: 36,
    height: FIELD_HEIGHT - 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 30,
    maxWidth: '100%',
    paddingLeft: Spacing.two,
    paddingRight: Spacing.two - 2,
    borderRadius: 15,
    borderWidth: 1,
  },
  filterChipText: {
    flexShrink: 1,
    fontSize: 13,
    fontFamily: Fonts.medium,
  },
  card: {
    borderWidth: 1,
    borderRadius: Radius.md,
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
  body: {
    flex: 1,
  },
  result: {
    paddingHorizontal: Spacing.three - 4,
    paddingVertical: Spacing.two,
    gap: 3,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  resultMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  resultChannel: {
    flex: 1,
    fontSize: 12,
    fontFamily: Fonts.medium,
  },
  resultTime: {
    fontSize: 12,
    fontFamily: Fonts.regular,
    fontVariant: ['tabular-nums'],
  },
  italic: {
    fontStyle: 'italic',
  },
  deleted: {
    opacity: 0.5,
  },
  struck: {
    textDecorationLine: 'line-through',
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three - 4,
    padding: Spacing.four,
  },
  emptyIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: Fonts.regular,
    textAlign: 'center',
  },
  intro: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.four,
    paddingBottom: Spacing.four,
    gap: Spacing.two,
  },
  introTitle: {
    fontSize: 17,
    fontFamily: Fonts.bold,
    textAlign: 'center',
  },
  filterList: {
    marginTop: Spacing.two,
    gap: Spacing.two - 2,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three - 4,
    height: 50,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  filterKey: {
    width: 52,
    fontSize: 15,
    fontFamily: Fonts.semiBold,
  },
  filterDescription: {
    flex: 1,
    fontSize: 15,
    fontFamily: Fonts.regular,
  },
})
