import { useCallback, useSyncExternalStore } from 'react'
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native'

import { useChatDisplay } from '@/components/chat/chat-display'
import { Icon } from '@/components/ui/icon'
import { MorphPressable } from '@/components/ui/morph-pressable'
import { Fonts, Shape, Spacing } from '@/constants/theme'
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
    <View style={[styles.card, { backgroundColor: colors.backgroundElement }]}>
      <Pressable
        onPress={onOpenThread}
        disabled={!hasThread}
        accessibilityRole={hasThread ? 'button' : undefined}
        accessibilityLabel={`Replying to ${reply.displayName}${hasThread ? '. View thread' : ''}`}
        android_ripple={{ color: colors.backgroundSelected }}
        style={({ pressed }) => [
          styles.target,
          pressed && Platform.OS !== 'android' && { backgroundColor: colors.backgroundSelected },
        ]}
      >
        <View style={[styles.badge, { backgroundColor: colors.primaryContainer }]}>
          <Icon name="reply" size={18} color={colors.onPrimaryContainer} />
        </View>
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
      <MorphPressable
        onPress={onCancel}
        accessibilityRole="button"
        accessibilityLabel="Cancel reply"
        hitSlop={8}
        radius={CANCEL_SIZE / 2}
        pressedRadius={Shape.small}
        style={({ pressed }) => [
          styles.cancel,
          { backgroundColor: pressed ? colors.backgroundSelected : 'transparent' },
        ]}
      >
        <Icon name="close" size={20} color={colors.textSecondary} />
      </MorphPressable>
    </View>
  )
}

const CANCEL_SIZE = 40

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Shape.largeIncreased,
    overflow: 'hidden',
    paddingRight: Spacing.one,
  },
  target: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'stretch',
    gap: Spacing.three - 4,
    paddingVertical: Spacing.two + 2,
    paddingLeft: Spacing.two + 2,
  },
  badge: {
    width: 36,
    height: 36,
    borderRadius: Shape.medium,
    alignItems: 'center',
    justifyContent: 'center',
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
    width: CANCEL_SIZE,
    height: CANCEL_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
