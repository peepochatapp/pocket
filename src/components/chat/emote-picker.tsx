import { Image } from 'expo-image'
import { useEffect, useMemo, useState } from 'react'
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

import { Icon } from '@/components/ui/icon'
import { Sheet, SheetScrollable } from '@/components/ui/sheet'
import { Fonts, Radius, Spacing } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'
import { chatStore } from '@/lib/chat/chat-store'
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

function dedupe(entries: EmoteEntry[], seen: Set<string>) {
  return entries.filter((entry) => {
    if (seen.has(entry.code)) return false
    seen.add(entry.code)
    return true
  })
}

export function EmotePicker({ visible, channelLogin, onClose, onPick }: Props) {
  const colors = useTheme()
  const { width } = useWindowDimensions()
  const [query, setQuery] = useState('')
  const [userEmotes, setUserEmotes] = useState<EmoteEntry[] | null>(null)

  useEffect(() => {
    if (!visible) return
    let cancelled = false
    void chatStore.loadUserEmotes().then((emotes) => {
      if (!cancelled) setUserEmotes(emotes)
    })
    return () => {
      cancelled = true
    }
  }, [visible])

  const columns = Math.max(5, Math.floor((width - Spacing.three * 2) / CELL))

  const sections = useMemo<Section[]>(() => {
    if (!visible) return []
    const needle = query.trim().toLowerCase()
    const match = (entry: EmoteEntry) => !needle || entry.code.toLowerCase().includes(needle)
    const seen = new Set<string>()

    const channel = dedupe(flattenProviders(chatStore.getChannelEmotes(channelLogin)).filter(match), seen)
    const twitch = dedupe((userEmotes ?? []).filter(match), seen)
    const global = dedupe(flattenProviders(chatStore.getGlobalEmotes()).filter(match), seen)

    return [
      { title: 'This channel', data: chunk(channel, columns) },
      { title: 'Twitch', data: chunk(twitch, columns) },
      { title: 'Global', data: chunk(global, columns) },
    ].filter((section) => section.data.length > 0)
  }, [channelLogin, columns, query, userEmotes, visible])

  const close = () => {
    setQuery('')
    onClose()
  }

  return (
    <Sheet visible={visible} onClose={close} maxHeight="75%" fill>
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
                      source={emote.url}
                      style={styles.image}
                      contentFit="contain"
                      cachePolicy="memory-disk"
                      recyclingKey={emote.url}
                      transition={0}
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
