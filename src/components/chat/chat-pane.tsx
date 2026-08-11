import { useCallback, useEffect, useRef } from 'react'
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  View,
  type ListRenderItem,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { ChatComposer } from '@/components/chat/chat-composer'
import { ChatMessageRow } from '@/components/chat/chat-message-row'
import { Spacing } from '@/constants/theme'
import type { ChatTimelineItem } from '@/hooks/twitch/use-twitch-chat'
import { useTheme } from '@/hooks/use-theme'

type Props = {
  channelLogin: string
  items: ChatTimelineItem[]
  onSend: (text: string) => boolean
}

function itemId(item: ChatTimelineItem): string {
  return item.message.id
}

export function ChatPane({ channelLogin, items, onSend }: Props) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const listRef = useRef<FlatList<ChatTimelineItem>>(null)
  const lastItemId = items.length > 0 ? itemId(items[items.length - 1]!) : null

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      listRef.current?.scrollToEnd({ animated: false })
    })
  }, [])

  useEffect(() => {
    scrollToBottom()
  }, [channelLogin, lastItemId, scrollToBottom])

  const renderItem: ListRenderItem<ChatTimelineItem> = ({ item, index }) => {
    if (item.kind === 'system') {
      return (
        <Text style={[styles.system, { color: colors.textSecondary }]}>
          {item.message.text}
        </Text>
      )
    }

    return <ChatMessageRow message={item.message} striped={index % 2 === 1} />
  }

  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: colors.chatBackground }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}>
      <FlatList
        ref={listRef}
        data={items}
        keyExtractor={itemId}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        style={styles.list}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={scrollToBottom}
        ListEmptyComponent={
          <Text style={[styles.empty, { color: colors.textSecondary }]}>
            {channelLogin
              ? 'Waiting for chat messages…'
              : 'Open the sidebar and add a Twitch channel.'}
          </Text>
        }
      />

      <View style={{ paddingBottom: Math.max(insets.bottom, Spacing.two) }}>
        <ChatComposer
          channelLogin={channelLogin}
          disabled={!channelLogin}
          onSend={onSend}
        />
      </View>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingVertical: Spacing.two,
    flexGrow: 1,
  },
  empty: {
    textAlign: 'center',
    marginTop: Spacing.five,
    paddingHorizontal: Spacing.four,
    fontSize: 14,
  },
  system: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    fontSize: 12,
    fontStyle: 'italic',
  },
})
