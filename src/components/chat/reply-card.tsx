import { useCallback, useSyncExternalStore } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { useChatDisplay } from '@/components/chat/chat-display'
import { Icon } from '@/components/ui/icon'
import { Fonts, Radius, Spacing } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'
import { chatStore } from '@/lib/chat/chat-store'
import { hasReplyThread, type ReplyTarget } from '@/lib/chat/reply-threads'
import { usernameColor } from '@/lib/chat/username-color'

type Props = {
  channelLogin: string
  reply: ReplyTarget
  onOpenThread: () => void
  onCancel: () => void
}

export function ReplyCard({ channelLogin, reply, onOpenThread, onCancel }: Props) {
  const colors = useTheme()
  const { readableUsernames } = useChatDisplay()
  const nameColor = usernameColor(
    reply.color,
    reply.userName,
    colors.chatBackground,
    readableUsernames,
  )
  const subscribe = useCallback(
    (listener: () => void) => chatStore.subscribeRoom(channelLogin, listener),
    [channelLogin],
  )
  const hasThread = useSyncExternalStore(subscribe, () =>
    hasReplyThread(chatStore.getRows(channelLogin), reply),
  )

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.backgroundElement, borderColor: colors.chromeButtonBorder },
      ]}
    >
      <Pressable
        onPress={onOpenThread}
        disabled={!hasThread}
        accessibilityRole={hasThread ? 'button' : undefined}
        accessibilityLabel={`Replying to ${reply.displayName}${hasThread ? '. View thread' : ''}`}
        style={({ pressed }) => [
          styles.target,
          pressed && { backgroundColor: colors.backgroundSelected },
        ]}
      >
        <View style={styles.text}>
          <Text style={[styles.label, { color: colors.textSecondary }]} numberOfLines={1}>
            Replying to <Text style={[styles.name, { color: nameColor }]}>{reply.displayName}</Text>
          </Text>
          <Text style={[styles.quote, { color: colors.text }]} numberOfLines={1}>
            {reply.text}
          </Text>
          {hasThread ? (
            <Text style={[styles.link, { color: colors.chatLink }]}>Tap to view full thread</Text>
          ) : null}
        </View>
      </Pressable>
      <Pressable
        onPress={onCancel}
        accessibilityRole="button"
        accessibilityLabel="Cancel reply"
        style={styles.cancel}
      >
        {({ pressed }) => (
          <View
            style={[
              styles.cancelCircle,
              { backgroundColor: pressed ? colors.chromeButtonBorder : colors.backgroundSelected },
            ]}
          >
            <Icon name="close" size={18} color={colors.text} />
          </View>
        )}
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Radius.md,
    borderWidth: 1,
    overflow: 'hidden',
  },
  target: {
    flex: 1,
    flexDirection: 'row',
    alignSelf: 'stretch',
    paddingVertical: Spacing.two,
    paddingLeft: Spacing.three - 4,
  },
  text: {
    flex: 1,
    gap: 1,
  },
  label: {
    fontSize: 12,
    fontFamily: Fonts.medium,
  },
  name: {
    fontFamily: Fonts.semiBold,
  },
  quote: {
    fontSize: 14,
    lineHeight: 19,
    fontFamily: Fonts.regular,
  },
  link: {
    fontSize: 12,
    fontFamily: Fonts.semiBold,
  },
  cancel: {
    width: 52,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
