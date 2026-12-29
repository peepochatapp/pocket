import * as Haptics from 'expo-haptics'
import { Image } from 'expo-image'
import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import {
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from 'react-native'
import Animated, {
  scrollTo,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated'
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets'

import { emoteSource, useChatDisplay, type ChatDisplay } from '@/components/chat/chat-display'
import { LoadingIndicator } from '@/components/ui/loading-indicator'
import { Icon } from '@/components/ui/icon'
import { Sheet, SheetScrollable } from '@/components/ui/sheet'
import { Fonts, Radius, Spacing, type ThemeColors } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { getEmoteOwner, useEmoteOwners } from '@/hooks/chat/use-emote-owners'
import { useTheme } from '@/hooks/use-theme'
import { chatStore } from '@/lib/chat/chat-store'
import {
  buildMenuPages,
  PROVIDER_LABELS,
  ratioBucket,
  searchMenuPages,
  type MenuPage,
  type MenuSection,
} from '@/lib/emotes/emote-menu'
import { EMOTE_PROVIDERS } from '@/lib/emotes/emote-details'
import type { EmoteEntry, EmoteProvider } from '@/lib/emotes/emotes'

const MIN_CELL = 46
const GRID_PAD = 6
const HEADER_HEIGHT = 30
const TAB_HEIGHT = 42
const SIDEBAR_WIDTH = 54
const SIDEBAR_ITEM = 44
const SIDEBAR_ICON = 34
const SIDEBAR_CLIP = SIDEBAR_ICON - 6
const BUCKET_UNITS = { 1: 1, 2: 1.5, 3: 2, 4: 3 } as const
const SHEET_FRACTION = 0.75
const GRID_WINDOW = 3
const SETTLE_FRAMES = 10
const PROVIDER_BIT: Record<EmoteProvider, number> = { twitch: 1, '7tv': 2, bttv: 4, ffz: 8 }

type Props = {
  visible: boolean
  channelLogin: string
  onClose: () => void
  onPick: (code: string) => void
  onInspect?: (emote: EmoteEntry) => void
}

const subscribeUserEmotes = (listener: () => void) => chatStore.subscribeUserEmotes(listener)
const getUserEmotes = () => chatStore.getUserEmotes()

let lastProvider: EmoteProvider = 'twitch'

export function EmotePicker({
  visible,
  channelLogin,
  onClose,
  onPick: onPickProp,
  onInspect: onInspectProp,
}: Props) {
  const colors = useTheme()
  const callbacks = useRef({ onPickProp, onInspectProp })
  useEffect(() => {
    callbacks.current = { onPickProp, onInspectProp }
  })
  const onPick = useCallback((code: string) => callbacks.current.onPickProp(code), [])
  const inspect = useCallback((emote: EmoteEntry) => callbacks.current.onInspectProp?.(emote), [])
  const onInspect = onInspectProp ? inspect : undefined
  const { account } = usePeepochat()
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const userEmotes = useSyncExternalStore(subscribeUserEmotes, getUserEmotes)
  const subscribeCatalog = useCallback(
    (listener: () => void) => chatStore.subscribeEmoteCatalog(channelLogin, listener),
    [channelLogin],
  )
  const catalog = useSyncExternalStore(subscribeCatalog, () =>
    chatStore.getEmoteCatalog(channelLogin),
  )

  const followerEmotes = useSyncExternalStore(subscribeUserEmotes, () =>
    chatStore.getFollowerEmotes(channelLogin),
  )

  const needsUserEmotes = userEmotes === null
  useEffect(() => {
    if (visible && needsUserEmotes) void chatStore.loadUserEmotes()
  }, [needsUserEmotes, visible])
  useEffect(() => {
    if (visible) void chatStore.loadFollowerEmotes(channelLogin)
  }, [catalog, channelLogin, visible])

  const [shown, setShown] = useState(visible)
  if (visible && !shown) setShown(true)

  const roomId = shown ? chatStore.getRoomId(channelLogin) : null
  const ownerIds = useMemo(() => {
    if (!shown) return []
    const ids = new Set<string>()
    if (roomId) ids.add(roomId)
    for (const emote of userEmotes ?? [])
      if (emote.ownerId && emote.ownerId !== '0') ids.add(emote.ownerId)
    return [...ids].sort()
  }, [roomId, shown, userEmotes])
  const ownersVersion = useEmoteOwners(ownerIds)
  const channelName = getEmoteOwner(roomId)?.name ?? channelLogin

  const enabled = shown ? chatStore.getEnabledProviders() : null
  const allPages = useMemo<MenuPage[]>(() => {
    if (!shown) return []
    return buildMenuPages({
      userEmotes,
      followerEmotes,
      channel: chatStore.getChannelEmotes(channelLogin),
      global: chatStore.getGlobalEmotes(),
      roomId,
      channelName,
      ownerName: (id) => getEmoteOwner(id)?.name,
    })
    // catalog only signals that the channel or global emotes changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog, channelLogin, channelName, followerEmotes, ownersVersion, roomId, shown, userEmotes])

  const pages = useMemo(
    () =>
      allPages.filter((page) => page.provider === 'twitch' || enabled?.[page.provider] !== false),
    [allPages, enabled],
  )
  const needle = deferredQuery.trim().toLowerCase()
  const searching = needle.length > 0
  const results = useMemo(() => searchMenuPages(pages, needle), [needle, pages])

  const loading: Record<EmoteProvider, boolean> = {
    twitch: !!account && userEmotes === null,
    '7tv': catalog === null,
    bttv: catalog === null,
    ffz: catalog === null,
  }

  const dismissed = () => {
    setShown(false)
    setQuery('')
  }

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      onDismissed={dismissed}
      maxHeight={`${SHEET_FRACTION * 100}%`}
      fill
      baseColor={colors.tray}
    >
      <View style={styles.header}>
        <View
          style={[
            styles.search,
            { backgroundColor: colors.backgroundElement, borderColor: colors.chromeButtonBorder },
          ]}
        >
          <Icon name="search" size={18} color={colors.textSecondary} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search emotes"
            placeholderTextColor={colors.textSecondary}
            autoCapitalize="none"
            autoCorrect={false}
            cursorColor={colors.chatLink}
            returnKeyType="search"
            style={[styles.searchInput, { color: colors.text }]}
          />
          {query ? (
            <Pressable
              onPress={() => setQuery('')}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <Icon name="close" size={16} color={colors.textSecondary} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {shown && pages.length > 0 ? (
        <View style={styles.body}>
          <EmotePager
            key={channelLogin}
            pages={pages}
            loading={loading}
            signedIn={!!account}
            paused={searching}
            colors={colors}
            onPick={onPick}
            onInspect={onInspect}
          />
          {searching ? (
            <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.tray }]}>
              <SearchResults
                needle={needle}
                results={results}
                colors={colors}
                onPick={onPick}
                onInspect={onInspect}
              />
            </View>
          ) : null}
        </View>
      ) : null}
    </Sheet>
  )
}

function ProviderIcon({
  provider,
  size,
  color,
}: {
  provider: EmoteProvider
  size: number
  color: string
}) {
  return (
    <Image
      source={EMOTE_PROVIDERS[provider].icon}
      style={{ width: size, height: size }}
      tintColor={color}
      contentFit="contain"
      transition={0}
    />
  )
}

type PagerProps = {
  pages: MenuPage[]
  loading: Record<EmoteProvider, boolean>
  signedIn: boolean
  paused: boolean
  colors: ThemeColors
  onPick: (code: string) => void
  onInspect?: (emote: EmoteEntry) => void
}

function EmotePager({ pages, loading, signedIn, paused, colors, onPick, onInspect }: PagerProps) {
  const display = useChatDisplay()
  const pagerRef = useAnimatedRef<Animated.ScrollView>()
  const [width, setWidth] = useState(0)
  const pageX = useSharedValue(0)
  const shownIndex = useSharedValue(-1)

  const [activeProvider, setActiveProvider] = useState(lastProvider)
  const activeIndex = Math.max(
    0,
    pages.findIndex((page) => page.provider === activeProvider),
  )
  const initialBit = PROVIDER_BIT[pages[activeIndex]!.provider]
  const [mounted, setMounted] = useState(initialBit)
  const [startOffset, setStartOffset] = useState<{ x: number; y: number }>()
  const [positions] = useState(() => new Map<EmoteProvider, Position>())
  const mountedMask = useSharedValue(initialBit)
  const pageSize = useSharedValue(0)
  const pageBits = useSharedValue<number[]>([])
  const jumpBit = useSharedValue(0)
  const idleFrames = useSharedValue(0)
  const watching = useSharedValue(false)

  const providers = pages.map((page) => page.provider)
  const providerKey = providers.join()

  const onSettle = useCallback((provider: EmoteProvider) => {
    setActiveProvider(provider)
    if (provider !== lastProvider) {
      lastProvider = provider
      void Haptics.selectionAsync()
    }
  }, [])

  const mount = (mask: number) => {
    'worklet'
    if (mask === mountedMask.get()) return
    mountedMask.set(mask)
    scheduleOnRN(setMounted, mask)
  }

  const visibleBits = () => {
    'worklet'
    const size = pageSize.get()
    if (size <= 0) return 0
    const bits = pageBits.get()
    const x = pageX.get()
    return (bits[Math.floor((x + 1) / size)] ?? 0) | (bits[Math.ceil((x - 1) / size)] ?? 0)
  }

  // Android can drop drag and animation end events, so pages are only unmounted
  // once scroll events have stopped arriving.
  const tick = (next: Tick) => {
    'worklet'
    idleFrames.set(idleFrames.get() + 1)
    if (idleFrames.get() < SETTLE_FRAMES) {
      requestAnimationFrame(() => next(next))
      return
    }
    watching.set(false)
    jumpBit.set(0)
    const visible = visibleBits()
    if (visible) mount(visible)
  }

  const watch = () => {
    'worklet'
    idleFrames.set(0)
    if (watching.get()) return
    watching.set(true)
    requestAnimationFrame(() => tick(tick))
  }

  const follow = (x: number) => {
    'worklet'
    pageX.set(x)
    const target = pageBits.get().indexOf(jumpBit.get())
    if (target >= 0 && Math.abs(x - target * pageSize.get()) <= 1) jumpBit.set(0)
    if (!jumpBit.get()) mount(mountedMask.get() | visibleBits())
    watch()
  }

  const scrollHandler = useAnimatedScrollHandler({
    onBeginDrag: (event) => {
      jumpBit.set(0)
      follow(event.contentOffset.x)
    },
    onScroll: (event) => {
      const pageWidth = event.layoutMeasurement.width
      // A resize can move the pager before the new page width is applied.
      if (pageWidth <= 0 || Math.abs(pageWidth - pageSize.get()) > 1) return
      follow(event.contentOffset.x)
      const index = Math.round(event.contentOffset.x / pageWidth)
      const provider = providers[index]
      if (provider && index !== shownIndex.get()) {
        shownIndex.set(index)
        scheduleOnRN(onSettle, provider)
      }
    },
  })

  const handleLayout = (event: LayoutChangeEvent) => {
    const next = event.nativeEvent.layout.width
    setWidth(next)
    if (next > 0) setStartOffset((offset) => offset ?? { x: activeIndex * next, y: 0 })
  }

  useEffect(() => {
    if (width <= 0) return
    const bits = providerKey.split(',').map((provider) => PROVIDER_BIT[provider as EmoteProvider])
    scheduleOnUI(() => {
      'worklet'
      pageSize.set(width)
      pageBits.set(bits)
      jumpBit.set(0)
      shownIndex.set(activeIndex)
      pageX.set(activeIndex * width)
      mount(bits[activeIndex]!)
      watch()
    })
    pagerRef.current?.scrollTo({ x: activeIndex * width, animated: false })
    // Only when the width or the pages change; swipes move activeIndex themselves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providerKey, width])

  const goTo = (index: number) => {
    const page = pages[index]
    if (width <= 0 || !page) return
    const bit = PROVIDER_BIT[page.provider]
    const x = index * width
    scheduleOnUI(() => {
      'worklet'
      const arrived = Math.abs(pageX.get() - x) <= 1
      if (arrived && !watching.get()) return
      jumpBit.set(bit)
      mount(mountedMask.get() | bit)
      watch()
      // Android keeps an earlier tab animation running when asked to scroll to where it already is.
      if (arrived) scrollTo(pagerRef, x > 0 ? x - 2 : x + 2, 0, false)
      scrollTo(pagerRef, x, 0, true)
    })
  }

  return (
    <View style={styles.pagerWrap}>
      <ProviderTabs
        pages={pages}
        activeIndex={activeIndex}
        pageX={pageX}
        pageWidth={width}
        colors={colors}
        onPress={goTo}
      />
      <View style={[styles.pager, { backgroundColor: colors.tray }]} onLayout={handleLayout}>
        {width > 0 ? (
          <Animated.ScrollView
            ref={pagerRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onScroll={scrollHandler}
            scrollEventThrottle={16}
            keyboardShouldPersistTaps="handled"
            bounces={false}
            overScrollMode="never"
            contentOffset={startOffset}
            contentContainerStyle={styles.pagerContent}
          >
            {pages.map((page, index) => (
              <View key={page.provider} style={{ width, height: '100%' }}>
                {mounted & PROVIDER_BIT[page.provider] ? (
                  <EmotePage
                    page={page}
                    positions={positions}
                    active={!paused && index === activeIndex}
                    width={width}
                    loading={loading[page.provider]}
                    signedIn={signedIn}
                    colors={colors}
                    display={display}
                    onPick={onPick}
                    onInspect={onInspect}
                  />
                ) : null}
              </View>
            ))}
          </Animated.ScrollView>
        ) : null}
      </View>
    </View>
  )
}

type Tick = (next: Tick) => void

type TabsProps = {
  pages: MenuPage[]
  activeIndex: number
  pageX: SharedValue<number>
  pageWidth: number
  colors: ThemeColors
  onPress: (index: number) => void
}

function ProviderTabs({ pages, activeIndex, pageX, pageWidth, colors, onPress }: TabsProps) {
  const [barWidth, setBarWidth] = useState(0)
  const tabWidth = pages.length > 0 ? barWidth / pages.length : 0

  const indicatorStyle = useAnimatedStyle(() => {
    const progress = pageWidth > 0 ? pageX.get() / pageWidth : 0
    return { transform: [{ translateX: progress * tabWidth + tabWidth * 0.15 }] }
  })

  return (
    <View
      style={[styles.tabs, { borderBottomColor: colors.divider }]}
      onLayout={(event) => setBarWidth(event.nativeEvent.layout.width)}
      accessibilityRole="tablist"
    >
      {pages.map((page, index) => {
        const selected = index === activeIndex
        const color = selected ? colors.text : colors.textSecondary
        return (
          <Pressable
            key={page.provider}
            onPress={() => onPress(index)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={PROVIDER_LABELS[page.provider]}
            style={styles.tab}
          >
            <ProviderIcon provider={page.provider} size={16} color={color} />
            <Text style={[styles.tabLabel, { color }, selected && styles.tabLabelActive]}>
              {PROVIDER_LABELS[page.provider]}
            </Text>
          </Pressable>
        )
      })}
      {tabWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.indicator,
            { width: tabWidth * 0.7, backgroundColor: colors.chatLink },
            indicatorStyle,
          ]}
        />
      ) : null}
    </View>
  )
}

type Cell = { emote: EmoteEntry; width: number }

type Item =
  { type: 'header'; key: string; label: string } | { type: 'row'; key: string; cells: Cell[] }

type Layout = {
  items: Item[]
  offsets: number[]
  heights: number[]
  sectionStarts: number[]
}

function layoutSections(
  sections: readonly Pick<MenuSection, 'id' | 'label' | 'emotes'>[],
  columns: number,
  unit: number,
): Layout {
  const items: Item[] = []
  const offsets: number[] = []
  const heights: number[] = []
  const sectionStarts: number[] = []
  let y = 0
  const push = (item: Item, height: number) => {
    items.push(item)
    offsets.push(y)
    heights.push(height)
    y += height
  }
  for (const section of sections) {
    sectionStarts.push(y)
    if (section.label)
      push({ type: 'header', key: `h:${section.id}`, label: section.label }, HEADER_HEIGHT)
    let row: Cell[] = []
    let used = 0
    const flush = () => {
      if (row.length === 0) return
      push({ type: 'row', key: `r:${section.id}:${items.length}`, cells: row }, unit)
      row = []
      used = 0
    }
    for (const emote of section.emotes) {
      const units = Math.min(columns, BUCKET_UNITS[ratioBucket(emote)])
      if (used + units > columns + 0.001) flush()
      row.push({ emote, width: units * unit })
      used += units
    }
    flush()
  }
  return { items, offsets, heights, sectionStarts }
}

type Position = { y: number; section: number; pinned: boolean }

type PageProps = {
  page: MenuPage
  positions: Map<EmoteProvider, Position>
  active: boolean
  width: number
  loading: boolean
  signedIn: boolean
  colors: ThemeColors
  display: ChatDisplay
  onPick: (code: string) => void
  onInspect?: (emote: EmoteEntry) => void
}

const EmotePage = memo(function EmotePage({
  page,
  positions,
  active,
  width,
  loading,
  signedIn,
  colors,
  display,
  onPick,
  onInspect,
}: PageProps) {
  const listRef = useRef<FlatList<Item>>(null)
  const [saved] = useState(() => positions.get(page.provider))
  const [contentOffset] = useState(() => ({ x: 0, y: saved?.y ?? 0 }))
  const offsetRef = useRef(contentOffset.y)
  const [offsetReady, setOffsetReady] = useState(contentOffset.y === 0)
  const sidebarRef = useRef<ScrollViewInstance>(null)
  // A ref, not state: it changes every frame while the sheet resizes.
  const sidebarHeight = useRef(0)

  const gridWidth = width - SIDEBAR_WIDTH - StyleSheet.hairlineWidth - GRID_PAD * 2
  const columns = Math.max(4, Math.floor(gridWidth / MIN_CELL))
  const unit = gridWidth / columns
  const layout = useMemo(() => layoutSections(page.sections, columns, unit), [columns, page, unit])

  const rows = useRowsPerScreen(unit)

  const [current, setCurrent] = useState(saved?.section ?? 0)
  const pinned = useRef(saved?.pinned ?? false)
  const remember = (y: number, section: number) => {
    offsetRef.current = y
    positions.set(page.provider, { y, section, pinned: pinned.current })
  }
  const sectionAt = (y: number) => {
    const starts = layout.sectionStarts
    let low = 0
    let high = starts.length - 1
    while (low < high) {
      const mid = (low + high + 1) >> 1
      if (starts[mid]! <= y + 1) low = mid
      else high = mid - 1
    }
    return low
  }

  const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = event.nativeEvent.contentOffset.y
    const next = pinned.current ? current : sectionAt(y)
    remember(y, next)
    if (next !== current) setCurrent(next)
  }

  const jumpTo = (index: number) => {
    pinned.current = true
    setCurrent(index)
    const y = layout.sectionStarts[index] ?? 0
    remember(y, index)
    listRef.current?.scrollToOffset({ offset: y, animated: true })
  }

  const currentIndex = Math.min(current, page.sections.length - 1)
  const revealSection = useCallback((index: number, animated: boolean) => {
    const height = sidebarHeight.current
    if (height <= 0 || index < 0) return
    const y = index * SIDEBAR_ITEM - (height - SIDEBAR_ITEM) / 2
    sidebarRef.current?.scrollTo({ y: Math.max(0, y), animated })
  }, [])
  useEffect(() => revealSection(currentIndex, true), [currentIndex, revealSection])

  const renderItem = useGridItem(unit, colors, display, onPick, onInspect)

  if (page.sections.length === 0) {
    return <PageEmpty page={page} loading={loading} signedIn={signedIn} colors={colors} />
  }

  return (
    <View style={styles.page}>
      <View style={[styles.sidebar, { borderRightColor: colors.divider }]}>
        <SheetScrollable active={false}>
          <ScrollView
            ref={sidebarRef}
            showsVerticalScrollIndicator={false}
            onLayout={(event) => {
              const first = sidebarHeight.current <= 0
              sidebarHeight.current = event.nativeEvent.layout.height
              if (first) revealSection(currentIndex, false)
            }}
            contentContainerStyle={styles.sidebarContent}
          >
            {page.sections.map((section, index) => (
              <SidebarButton
                key={section.id}
                section={section}
                selected={index === currentIndex}
                colors={colors}
                display={display}
                onPress={() => jumpTo(index)}
              />
            ))}
          </ScrollView>
        </SheetScrollable>
      </View>

      <SheetScrollable active={active && offsetReady} offsetRef={offsetRef}>
        <FlatList
          ref={listRef}
          style={styles.list}
          data={layout.items}
          keyExtractor={(item) => item.key}
          renderItem={renderItem}
          getItemLayout={(_, index) => ({
            length: layout.heights[index] ?? 0,
            offset: layout.offsets[index] ?? 0,
            index,
          })}
          contentOffset={contentOffset}
          onLayout={(event) => {
            const last = layout.items.length - 1
            const end = (layout.offsets[last] ?? 0) + (layout.heights[last] ?? 0) + Spacing.three
            const limit = Math.max(0, end - event.nativeEvent.layout.height)
            offsetRef.current = Math.min(offsetRef.current, limit)
            setOffsetReady(true)
          }}
          onScroll={handleScroll}
          onScrollBeginDrag={() => {
            pinned.current = false
          }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          initialNumToRender={rows}
          maxToRenderPerBatch={10}
          windowSize={GRID_WINDOW}
          removeClippedSubviews
          contentContainerStyle={styles.listContent}
        />
      </SheetScrollable>
    </View>
  )
})

function SidebarButton({
  section,
  selected,
  colors,
  display,
  onPress,
}: {
  section: MenuSection
  selected: boolean
  colors: ThemeColors
  display: ChatDisplay
  onPress: () => void
}) {
  const { icon } = section
  const avatar = icon.kind === 'channel' ? getEmoteOwner(icon.ownerId)?.avatarUrl : undefined
  let content
  if (avatar) {
    content = (
      <Image
        source={avatar}
        style={styles.sidebarFill}
        contentFit="cover"
        cachePolicy="memory-disk"
        transition={0}
      />
    )
  } else if (icon.kind === 'emote' && section.emotes[0]) {
    content = (
      <Image
        source={emoteSource(section.emotes[0], display)}
        style={styles.sidebarEmote}
        contentFit="contain"
        cachePolicy="memory-disk"
        autoplay={false}
        transition={0}
      />
    )
  } else {
    content = (
      <ProviderIcon
        provider={icon.kind === 'provider' ? icon.provider : 'twitch'}
        size={15}
        color={selected ? colors.text : colors.textSecondary}
      />
    )
  }

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={section.label}
      style={styles.sidebarItem}
    >
      <View
        style={[
          styles.sidebarRing,
          { borderColor: selected ? colors.chatLink : 'transparent', opacity: selected ? 1 : 0.75 },
        ]}
      >
        {/* Clipped by a plain view: Android's image view ignores rounded corners. */}
        <View style={[styles.sidebarClip, { backgroundColor: colors.backgroundElement }]}>
          {content}
        </View>
      </View>
    </Pressable>
  )
}

type RowProps = {
  cells: Cell[]
  height: number
  colors: ThemeColors
  display: ChatDisplay
  onPick: (code: string) => void
  onInspect?: (emote: EmoteEntry) => void
}

const EmoteRow = memo(function EmoteRow({
  cells,
  height,
  colors,
  display,
  onPick,
  onInspect,
}: RowProps) {
  const image = Math.min(34, Math.round(height * 0.7))
  return (
    <View style={[styles.gridRow, { height }]}>
      {cells.map(({ emote, width }) => (
        <Pressable
          key={`${emote.provider}-${emote.id}`}
          onPress={() => onPick(emote.code)}
          onLongPress={
            onInspect
              ? () => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
                  onInspect(emote)
                }
              : undefined
          }
          delayLongPress={350}
          accessibilityRole="button"
          accessibilityLabel={emote.code}
          accessibilityHint={onInspect ? 'Long press for details' : undefined}
          style={({ pressed }) => [
            styles.cell,
            { width, height },
            pressed && { backgroundColor: colors.backgroundSelected },
          ]}
        >
          <Image
            source={emoteSource(emote, display)}
            style={{ width: width - 6, height: image }}
            contentFit="contain"
            cachePolicy="memory-disk"
            recyclingKey={emote.url}
            transition={0}
            autoplay={display.animateEmotes}
          />
        </Pressable>
      ))}
    </View>
  )
})

function PageEmpty({
  page,
  loading,
  signedIn,
  colors,
}: {
  page: MenuPage
  loading: boolean
  signedIn: boolean
  colors: ThemeColors
}) {
  const label = PROVIDER_LABELS[page.provider]
  let message: string
  if (loading) message = ''
  else if (page.provider === 'twitch' && !signedIn) message = 'Sign in to use your Twitch emotes.'
  else if (page.provider === 'twitch') message = 'No Twitch emotes available yet.'
  else message = `No ${label} emotes in this channel.`

  return (
    <View style={styles.empty}>
      {loading ? (
        <LoadingIndicator color={colors.chatLink} size={40} />
      ) : (
        <Text style={[styles.emptyText, { color: colors.textSecondary }]}>{message}</Text>
      )}
    </View>
  )
}

function useRowsPerScreen(unit: number) {
  const { height } = useWindowDimensions()
  if (unit <= 0) return 1
  return Math.max(1, Math.ceil((height * SHEET_FRACTION - TAB_HEIGHT) / unit))
}

function useGridItem(
  unit: number,
  colors: ThemeColors,
  display: ChatDisplay,
  onPick: (code: string) => void,
  onInspect?: (emote: EmoteEntry) => void,
) {
  return useCallback(
    ({ item }: { item: Item }) =>
      item.type === 'header' ? (
        <Text numberOfLines={1} style={[styles.sectionTitle, { color: colors.textSecondary }]}>
          {item.label}
        </Text>
      ) : (
        <EmoteRow
          cells={item.cells}
          height={unit}
          colors={colors}
          display={display}
          onPick={onPick}
          onInspect={onInspect}
        />
      ),
    [colors, display, onInspect, onPick, unit],
  )
}

function SearchResults({
  needle,
  results,
  colors,
  onPick,
  onInspect,
}: {
  needle: string
  results: EmoteEntry[]
  colors: ThemeColors
  onPick: (code: string) => void
  onInspect?: (emote: EmoteEntry) => void
}) {
  const display = useChatDisplay()
  const listRef = useRef<FlatList<Item>>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: false })
  }, [needle])
  const gridWidth = width - GRID_PAD * 2
  const columns = Math.max(5, Math.floor(gridWidth / MIN_CELL))
  const unit = gridWidth / columns
  const layout = useMemo(
    () => layoutSections([{ id: 'results', label: '', emotes: results }], columns, unit),
    [columns, results, unit],
  )
  const renderItem = useGridItem(unit, colors, display, onPick, onInspect)
  const rows = useRowsPerScreen(unit)

  return (
    <View style={styles.page} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {width <= 0 ? null : results.length === 0 ? (
        <View style={styles.empty}>
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
            No emotes match that search.
          </Text>
        </View>
      ) : (
        <SheetScrollable>
          <FlatList
            ref={listRef}
            style={styles.list}
            data={layout.items}
            keyExtractor={(item) => item.key}
            renderItem={renderItem}
            getItemLayout={(_, index) => ({
              length: layout.heights[index] ?? 0,
              offset: layout.offsets[index] ?? 0,
              index,
            })}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            initialNumToRender={rows}
            maxToRenderPerBatch={10}
            windowSize={GRID_WINDOW}
            removeClippedSubviews
            contentContainerStyle={[styles.listContent, styles.resultsContent]}
          />
        </SheetScrollable>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.one,
  },
  search: {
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
  body: {
    flex: 1,
  },
  pagerWrap: {
    flex: 1,
  },
  tabs: {
    flexDirection: 'row',
    height: TAB_HEIGHT,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  tabLabel: {
    fontSize: 13,
    fontFamily: Fonts.medium,
  },
  tabLabelActive: {
    fontFamily: Fonts.semiBold,
  },
  indicator: {
    position: 'absolute',
    left: 0,
    bottom: 0,
    height: 2,
    borderRadius: 1,
  },
  pager: {
    flex: 1,
  },
  pagerContent: {
    height: '100%',
  },
  page: {
    flex: 1,
    flexDirection: 'row',
  },
  sidebar: {
    width: SIDEBAR_WIDTH,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  sidebarContent: {
    paddingVertical: Spacing.one,
  },
  sidebarItem: {
    height: SIDEBAR_ITEM,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sidebarRing: {
    width: SIDEBAR_ICON,
    height: SIDEBAR_ICON,
    borderRadius: SIDEBAR_ICON / 2,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sidebarClip: {
    width: SIDEBAR_CLIP,
    height: SIDEBAR_CLIP,
    borderRadius: SIDEBAR_CLIP / 2,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sidebarFill: {
    width: SIDEBAR_CLIP,
    height: SIDEBAR_CLIP,
  },
  sidebarEmote: {
    width: SIDEBAR_CLIP - 6,
    height: SIDEBAR_CLIP - 6,
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: GRID_PAD,
    paddingBottom: Spacing.three,
  },
  resultsContent: {
    paddingTop: Spacing.two,
  },
  sectionTitle: {
    height: HEADER_HEIGHT,
    paddingTop: 10,
    paddingHorizontal: 4,
    fontSize: 12,
    lineHeight: 16,
    fontFamily: Fonts.semiBold,
  },
  gridRow: {
    flexDirection: 'row',
  },
  cell: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.sm,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
  },
  emptyText: {
    fontSize: 14,
    fontFamily: Fonts.regular,
    textAlign: 'center',
  },
})
