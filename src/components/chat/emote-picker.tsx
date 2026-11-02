import { Image } from 'expo-image'
import { useCallback, useDeferredValue, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import {
  ActivityIndicator,
  Pressable,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native'

import { emoteSource, useChatDisplay } from '@/components/chat/chat-display'
import { Icon } from '@/components/ui/icon'
import { Sheet, SheetScrollable } from '@/components/ui/sheet'
import { Fonts, Radius, Spacing } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'
import { chatStore } from '@/lib/chat/chat-store'
import { lowerEmoteCode } from '@/lib/chat/completion'
import type { EmoteEntry, ProviderEmotes } from '@/lib/emotes/emotes'

const CELL = 48
const IMAGE = 32

type Props = {
  visible: boolean
  channelLogin: string
  onClose: () => void
  onPick: (code: string) => void
}

type Section = { title: string; data: EmoteEntry[][] }

function flattenProviders(emotes: ProviderEmotes | null): EmoteEntry[] {
  if (!emotes) return []
  return [...emotes['7tv'], ...emotes.bttv, ...emotes.ffz]
}

function chunk(entries: EmoteEntry[], size: number): EmoteEntry[][] {
  const rows: EmoteEntry[][] = []
  for (let index = 0; index < entries.length; index += size) {
    rows.push(entries.slice(index, index + size))
  }
  return rows
}

/** Entries matching `needle` whose code hasn't been listed yet. */
function pick(entries: readonly EmoteEntry[], needle: string, seen: Set<string>) {
  const picked: EmoteEntry[] = []
  for (const entry of entries) {
    if (seen.has(entry.code) || (needle && !lowerEmoteCode(entry).includes(needle))) continue
    seen.add(entry.code)
    picked.push(entry)
  }
  return picked
}

const subscribeUserEmotes = (listener: () => void) => chatStore.subscribeUserEmotes(listener)
const getUserEmotes = () => chatStore.getUserEmotes()

export function EmotePicker({ visible, channelLogin, onClose, onPick }: Props) {
  const colors = useTheme()
  const display = useChatDisplay()
  const { width } = useWindowDimensions()
  const [query, setQuery] = useState('')
  // Typing stays responsive while a long list filters.
  const deferredQuery = useDeferredValue(query)
  const userEmotes = useSyncExternalStore(subscribeUserEmotes, getUserEmotes)
  const subscribeCatalog = useCallback(
    (listener: () => void) => chatStore.subscribeEmoteCatalog(channelLogin, listener),
    [channelLogin]
  )
  // Channel and global emotes change together with the catalog.
  const catalog = useSyncExternalStore(subscribeCatalog, () => chatStore.getEmoteCatalog(channelLogin))

  const needsUserEmotes = userEmotes === null
  useEffect(() => {
    if (visible && needsUserEmotes) void chatStore.loadUserEmotes()
  }, [needsUserEmotes, visible])

  const columns = Math.max(5, Math.floor((width - Spacing.three * 2) / CELL))

  // True from opening until the close animation ends, so the grid doesn't empty mid-slide.
  const [shown, setShown] = useState(visible)
  if (visible && !shown) setShown(true)

  const sections = useMemo<Section[]>(() => {
    if (!shown) return []
    const needle = deferredQuery.trim().toLowerCase()
    const seen = new Set<string>()

    const channel = pick(flattenProviders(chatStore.getChannelEmotes(channelLogin)), needle, seen)
    const twitch = pick(userEmotes ?? [], needle, seen)
    const global = pick(flattenProviders(chatStore.getGlobalEmotes()), needle, seen)

    return [
      { title: 'This channel', data: chunk(channel, columns) },
      { title: 'Twitch', data: chunk(twitch, columns) },
      { title: 'Global', data: chunk(global, columns) },
    ].filter((section) => section.data.length > 0)
    // catalog only signals that the channel or global emotes changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog, channelLogin, columns, deferredQuery, shown, userEmotes])

  const dismissed = () => {
    setShown(false)
    setQuery('')
  }

  return (
    <Sheet visible={visible} onClose={onClose} onDismissed={dismissed} maxHeight="75%" fill>
      <View style={styles.header}>
        <View style={[styles.search, { backgroundColor: colors.backgroundElement, borderColor: colors.chromeButtonBorder }]}>
          <Icon name="search" size={18} color={colors.textSecondary} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search emotes"
            placeholderTextColor={colors.textSecondary}
            autoCapitalize="none"
            autoCorrect={false}
            cursorColor={colors.chatLink}
            style={[styles.searchInput, { color: colors.text }]}
          />
        </View>
      </View>

      {sections.length === 0 ? (
        <View style={styles.empty}>
          {userEmotes === null && !query ? (
            <ActivityIndicator color={colors.textSecondary} />
          ) : (
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
              {query ? 'No emotes match that search.' : 'No emotes available yet.'}
            </Text>
          )}
        </View>
      ) : (
        <SheetScrollable>
          <SectionList
            style={styles.list}
            sections={sections}
            keyExtractor={(row, index) => `${row[0]?.provider}-${row[0]?.id}-${index}`}
            keyboardShouldPersistTaps="handled"
            stickySectionHeadersEnabled={false}
            initialNumToRender={12}
            windowSize={7}
            contentContainerStyle={styles.listContent}
            renderSectionHeader={({ section }) => (
              <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>{section.title}</Text>
            )}
            renderItem={({ item }) => (
              <View style={styles.gridRow}>
                {item.map((emote) => (
                  <Pressable
                    key={`${emote.provider}-${emote.id}`}
                    onPress={() => onPick(emote.code)}
                    accessibilityRole="button"
                    accessibilityLabel={emote.code}
                    style={({ pressed }) => [
                      styles.cell,
                      pressed && { backgroundColor: colors.backgroundSelected },
                    ]}>
                    <Image
                      source={emoteSource(emote, display)}
                      style={styles.image}
                      contentFit="contain"
                      cachePolicy="memory-disk"
                      recyclingKey={emote.url}
                      transition={0}
                      autoplay={display.animateEmotes}
                    />
                  </Pressable>
                ))}
              </View>
            )}
          />
        </SheetScrollable>
      )}
    </Sheet>
  )
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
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
  list: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.three,
  },
  sectionTitle: {
    fontSize: 12,
    fontFamily: Fonts.semiBold,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginTop: Spacing.three - 4,
    marginBottom: Spacing.one,
  },
  gridRow: {
    flexDirection: 'row',
  },
  cell: {
    width: CELL,
    height: CELL,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.sm,
  },
  image: {
    width: IMAGE,
    height: IMAGE,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
  },
  emptyText: {
    fontSize: 14,
    fontFamily: Fonts.regular,
  },
})
