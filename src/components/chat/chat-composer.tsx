import { useImperativeHandle, useRef, useState, type Ref } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Icon } from '@/components/ui/icon'
import { Fonts, Radius, Spacing } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'

const MAX_LENGTH = 500
const COUNTER_THRESHOLD = 450
const CONTROL_HEIGHT = 42

export type ComposerReply = {
  messageId: string
  displayName: string
  text: string
}

export type ChatComposerHandle = {
  insert: (text: string) => void
  focus: () => void
}

type Props = {
  ref?: Ref<ChatComposerHandle>
  channelLogin: string
  canSend: boolean
  reply: ComposerReply | null
  onCancelReply: () => void
  onOpenEmotes: () => void
  onSend: (text: string, reply: ComposerReply | null) => boolean
}

// Drafts survive channel switches for the whole session.
const drafts = new Map<string, string>()

export function ChatComposer({
  ref,
  channelLogin,
  canSend,
  reply,
  onCancelReply,
  onOpenEmotes,
  onSend,
}: Props) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const inputRef = useRef<TextInput>(null)
  const [draft, setDraftState] = useState(() => drafts.get(channelLogin) ?? '')
  const [draftChannel, setDraftChannel] = useState(channelLogin)

  if (draftChannel !== channelLogin) {
    setDraftChannel(channelLogin)
    setDraftState(drafts.get(channelLogin) ?? '')
  }

  const setDraft = (value: string) => {
    drafts.set(channelLogin, value)
    setDraftState(value)
  }

  useImperativeHandle(ref, () => ({
    insert: (text: string) => {
      const current = drafts.get(channelLogin) ?? ''
      const spacer = current.length > 0 && !current.endsWith(' ') ? ' ' : ''
      setDraft(`${current}${spacer}${text} `.slice(0, MAX_LENGTH))
    },
    focus: () => inputRef.current?.focus(),
  }))

  const enabled = canSend && Boolean(channelLogin)
  const hasText = draft.trim().length > 0
  const sendable = enabled && hasText

  const submit = () => {
    if (!sendable) return
    if (onSend(draft, reply)) {
      setDraft('')
    }
  }

  return (
    <View
      style={[
        styles.wrap,
        {
          borderTopColor: colors.divider,
          backgroundColor: colors.background,
          paddingBottom: Math.max(insets.bottom, Spacing.two) + Spacing.one,
        },
      ]}>
      {reply ? (
        <View style={styles.replyBar}>
          <Icon name="reply" size={14} color={colors.textSecondary} />
          <Text style={[styles.replyText, { color: colors.textSecondary }]} numberOfLines={1}>
            Replying to <Text style={[styles.replyName, { color: colors.text }]}>@{reply.displayName}</Text>
            : {reply.text}
          </Text>
          <Pressable
            onPress={onCancelReply}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Cancel reply">
            <Icon name="close" size={16} color={colors.textSecondary} />
          </Pressable>
        </View>
      ) : null}

      <View style={styles.row}>
        <View
          style={[
            styles.inputWrap,
            { borderColor: colors.inputBorder, opacity: enabled ? 1 : 0.6 },
          ]}>
          <TextInput
            ref={inputRef}
            value={draft}
            onChangeText={setDraft}
            placeholder={enabled ? 'Send a message...' : canSend ? 'Add a channel to chat' : 'Sign in to chat'}
            placeholderTextColor={colors.textSecondary}
            editable={enabled}
            maxLength={MAX_LENGTH}
            multiline
            submitBehavior="submit"
            returnKeyType="send"
            onSubmitEditing={submit}
            cursorColor={colors.chatLink}
            selectionColor={colors.primary}
            style={[styles.input, { color: colors.text }]}
          />
          <Pressable
            onPress={onOpenEmotes}
            disabled={!enabled}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Emotes"
            style={({ pressed }) => [styles.emojiButton, pressed && { opacity: 0.6 }]}>
            <Icon name="emoji" size={22} color={colors.textSecondary} />
          </Pressable>
        </View>

        <Pressable
          onPress={submit}
          disabled={!sendable}
          accessibilityRole="button"
          accessibilityLabel="Send message"
          style={({ pressed }) => [
            styles.send,
            {
              borderColor: colors.shine,
              experimental_backgroundImage: `linear-gradient(to bottom, ${colors.shineBase}, ${colors.shine}, ${colors.shineBase})`,
              backgroundColor: colors.shineBase,
              opacity: !sendable ? 0.55 : pressed ? 0.85 : 1,
            },
          ]}>
          <Icon name="send" size={20} color={colors.primaryForeground} />
        </Pressable>
      </View>

      {draft.length >= COUNTER_THRESHOLD ? (
        <Text style={[styles.counter, { color: draft.length >= MAX_LENGTH ? colors.destructive : colors.textSecondary }]}>
          {MAX_LENGTH - draft.length}
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: Spacing.three - 4,
    paddingTop: Spacing.two + 2,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Spacing.two,
  },
  replyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.one,
  },
  replyText: {
    flex: 1,
    fontSize: 12,
    fontFamily: Fonts.regular,
  },
  replyName: {
    fontFamily: Fonts.semiBold,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Spacing.two,
  },
  inputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-end',
    minHeight: CONTROL_HEIGHT,
    borderWidth: 1,
    borderRadius: Radius.md,
  },
  input: {
    flex: 1,
    minHeight: CONTROL_HEIGHT - 2,
    maxHeight: 110,
    paddingLeft: Spacing.three - 4,
    paddingRight: Spacing.one,
    paddingTop: 10,
    paddingBottom: 10,
    fontSize: 15,
    lineHeight: 20,
    fontFamily: Fonts.regular,
    textAlignVertical: 'center',
  },
  emojiButton: {
    width: 40,
    height: CONTROL_HEIGHT - 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  send: {
    width: CONTROL_HEIGHT,
    height: CONTROL_HEIGHT,
    borderRadius: Radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  counter: {
    position: 'absolute',
    right: Spacing.three + CONTROL_HEIGHT,
    top: 0,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
})
