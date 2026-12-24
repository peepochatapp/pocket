import { Image } from 'expo-image'
import { useRef, useState } from 'react'
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native'

import { CARD_PADDING } from '@/components/cards/card-parts'
import { EmoteCard, emoteCardFooter } from '@/components/cards/emote-card'
import { Icon } from '@/components/ui/icon'
import { MorphPressable } from '@/components/ui/morph-pressable'
import { Sheet, SheetScrollable, useSheetResize } from '@/components/ui/sheet'
import { Fonts, Shape, Spacing } from '@/constants/theme'
import { usePerformance } from '@/context/performance-context'
import { useTheme } from '@/hooks/use-theme'
import { EMOTE_PROVIDERS, emoteKey } from '@/lib/emotes/emote-details'
import type { EmoteEntry } from '@/lib/emotes/emotes'

export type Overlay = { key: string; emote: EmoteEntry; count: number }

const ROW_HEIGHT = 64
const MAX_THUMBNAILS = 3

export function uniqueOverlays(overlays: readonly EmoteEntry[]): Overlay[] {
  const unique = new Map<string, Overlay>()
  for (const emote of overlays) {
    const key = emoteKey(emote)
    const existing = unique.get(key)
    if (existing) existing.count += 1
    else unique.set(key, { key, emote, count: 1 })
  }
  return [...unique.values()]
}

function getItemLayout(_: unknown, index: number) {
  return { length: ROW_HEIGHT, offset: ROW_HEIGHT * index, index }
}

export function OverlaysButton({
  overlays,
  onPress,
}: {
  overlays: Overlay[]
  onPress: () => void
}) {
  const colors = useTheme()
  const { animateEmotes } = usePerformance()
  return (
    <MorphPressable
      onPress={onPress}
      accessibilityRole="button"
      radius={Shape.large}
      pressedRadius={Shape.small}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: pressed ? colors.backgroundSelected : colors.backgroundElement },
      ]}
    >
      <View style={styles.thumbnails}>
        {overlays.slice(0, MAX_THUMBNAILS).map(({ key, emote }) => (
          <Image
            key={key}
            source={emote.url}
            style={styles.thumbnail}
            contentFit="contain"
            cachePolicy="memory-disk"
            transition={0}
            autoplay={animateEmotes}
          />
        ))}
      </View>
      <Text style={[styles.buttonLabel, { color: colors.text }]} numberOfLines={1}>
        {overlays.length} overlaid emote{overlays.length === 1 ? '' : 's'}
      </Text>
      <Icon name="chevronRight" size={20} color={colors.textSecondary} />
    </MorphPressable>
  )
}

export function OverlaysSheet({
  overlays,
  visible,
  onClose,
  onOpenUrl,
}: {
  overlays: Overlay[]
  visible: boolean
  onClose: () => void
  onOpenUrl: (url: string) => void
}) {
  const [wasVisible, setWasVisible] = useState(visible)
  const [picked, setPicked] = useState<EmoteEntry | null>(null)
  const [listIndex, setListIndex] = useState(0)

  if (visible !== wasVisible) {
    setWasVisible(visible)
    if (visible) {
      setPicked(null)
      setListIndex(0)
    }
  }

  const showList = () => setPicked(null)

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      onBack={picked ? showList : undefined}
      maxHeight="85%"
      expandable
      resizable
      footer={picked ? emoteCardFooter(picked, onOpenUrl) : null}
    >
      {picked ? (
        <EmoteCard emote={picked} onOpenUrl={onOpenUrl} onBack={showList} />
      ) : (
        <OverlayList
          overlays={overlays}
          initialIndex={listIndex}
          onPick={(emote, topIndex) => {
            setListIndex(topIndex)
            setPicked(emote)
          }}
        />
      )}
    </Sheet>
  )
}

function OverlayList({
  overlays,
  initialIndex,
  onPick,
}: {
  overlays: Overlay[]
  initialIndex: number
  onPick: (emote: EmoteEntry, topIndex: number) => void
}) {
  const colors = useTheme()
  const { animateEmotes } = usePerformance()
  const resize = useSheetResize()
  const offset = useRef(initialIndex * ROW_HEIGHT)

  const pick = (emote: EmoteEntry) => {
    const topIndex = Math.max(0, Math.round(offset.current / ROW_HEIGHT))
    resize(() => onPick(emote, topIndex))
  }

  return (
    <>
      <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
        Overlaid emotes
      </Text>
      <SheetScrollable offsetRef={offset}>
        <FlatList
          data={overlays}
          keyExtractor={(overlay) => overlay.key}
          getItemLayout={getItemLayout}
          initialScrollIndex={initialIndex}
          initialNumToRender={12}
          maxToRenderPerBatch={12}
          windowSize={3}
          onScroll={(event) => {
            offset.current = event.nativeEvent.contentOffset.y
          }}
          contentContainerStyle={styles.list}
          renderItem={({ item: { emote, count } }) => (
            <Pressable
              onPress={() => pick(emote)}
              accessibilityRole="button"
              accessibilityLabel={count > 1 ? `${emote.code}, used ${count} times` : emote.code}
              style={({ pressed }) => [
                styles.row,
                pressed && { backgroundColor: colors.backgroundElement },
              ]}
            >
              <Image
                source={emote.url}
                style={styles.rowImage}
                contentFit="contain"
                cachePolicy="memory-disk"
                transition={0}
                autoplay={animateEmotes}
              />
              <View style={styles.rowText}>
                <Text
                  style={[styles.rowCode, { color: colors.text }]}
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.2}
                >
                  {emote.code}
                </Text>
                <Text
                  style={[styles.rowProvider, { color: colors.textSecondary }]}
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.2}
                >
                  {EMOTE_PROVIDERS[emote.provider].label}
                </Text>
              </View>
              {count > 1 ? (
                <Text
                  style={[
                    styles.count,
                    {
                      color: colors.onSecondaryContainer,
                      backgroundColor: colors.secondaryContainer,
                    },
                  ]}
                  maxFontSizeMultiplier={1.2}
                >
                  ×{count}
                </Text>
              ) : null}
              <Icon name="chevronRight" size={20} color={colors.textSecondary} />
            </Pressable>
          )}
        />
      </SheetScrollable>
    </>
  )
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 2,
    minHeight: 44,
    paddingHorizontal: Spacing.three - 2,
    overflow: 'hidden',
  },
  thumbnails: {
    flexDirection: 'row',
    gap: Spacing.one,
  },
  thumbnail: {
    width: 24,
    height: 24,
  },
  buttonLabel: {
    flex: 1,
    fontSize: 14,
    fontFamily: Fonts.medium,
  },
  title: {
    fontSize: 17,
    fontFamily: Fonts.bold,
    paddingHorizontal: CARD_PADDING,
    paddingTop: Spacing.one,
    paddingBottom: Spacing.two,
  },
  list: {
    paddingHorizontal: CARD_PADDING - Spacing.two,
  },
  row: {
    height: ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three - 4,
    paddingHorizontal: Spacing.two,
    borderRadius: Shape.medium,
  },
  rowImage: {
    width: 56,
    height: 44,
  },
  rowText: {
    flex: 1,
  },
  rowCode: {
    fontSize: 16,
    fontFamily: Fonts.medium,
  },
  rowProvider: {
    fontSize: 13,
    fontFamily: Fonts.regular,
  },
  count: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: Shape.small,
    overflow: 'hidden',
    fontSize: 12,
    fontFamily: Fonts.bold,
  },
})
