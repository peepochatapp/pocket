import * as Haptics from 'expo-haptics'
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type Ref,
} from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { useChatDisplay } from '@/components/chat/chat-display'
import { ChatModesSheet } from '@/components/chat/chat-modes-sheet'
import { useComposerOverlay, type ComposerOverlayRef } from '@/components/chat/composer-overlay'
import { ComposerNoticeBanner } from '@/components/chat/composer-notice'
import { ReplyCard } from '@/components/chat/reply-card'
import {
  CommandSuggestions,
  EmoteSuggestionList,
  SuggestionChips,
  type ChipItem,
} from '@/components/chat/composer-suggestions'
import { Collapse } from '@/components/ui/collapse'
import { Icon } from '@/components/ui/icon'
import { Fonts, PressedOpacity, Radius, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useChatRole } from '@/hooks/chat/use-chat'
import { useTheme } from '@/hooks/use-theme'
import { chatStore } from '@/lib/chat/chat-store'
import { findCommandCompletion, type ChatCommand } from '@/lib/chat/commands/definitions'
import { canModerateChannel, runChatCommand } from '@/lib/chat/commands/run'
import {
  applyNicknameMentions,
  emoteSearchIndex,
  findChatterSuggestions,
  findEmoteSuggestions,
  findInlineEmoteSuggestions,
  getWordAtCursor,
  replaceRange,
  type TextRange,
} from '@/lib/chat/completion'
import type { ReplyTarget } from '@/lib/chat/reply-threads'
import type { UserCardTarget } from '@/lib/chat/user-card'
import type { EmoteEntry } from '@/lib/emotes/emotes'

const MAX_LENGTH = 500
const COUNTER_THRESHOLD = 450
const CONTROL_HEIGHT = 42
// How long a sent message can still be bounced back into the composer.
const RESTORE_WINDOW_MS = 8_000

export type ComposerReply = ReplyTarget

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
  /** Twitch refused a reply, so put it back. */
  onRestoreReply: (reply: ComposerReply) => void
  /** Tapping the reply bar shows the thread it's in. */
  onOpenThread: (reply: ComposerReply) => void
  /** A message or command went through. */
  onSent: () => void
  onOpenEmotes: () => void
  onOpenUserCard: (target: UserCardTarget) => void
  /** Where the suggestion chips float, above the composer. */
  overlayRef?: ComposerOverlayRef
}

type Selection = { start: number; end: number }

/** A message waiting for Twitch to echo it back or refuse it. */
type PendingSend = {
  channel: string
  composerText: string
  sentText: string
  isAction: boolean
  reply: ComposerReply | null
  at: number
}

// Drafts survive channel switches for the whole session.
const drafts = new Map<string, string>()
const NO_EMOTES: EmoteEntry[] = []
// Same emote, same chip object, so unchanged chips skip re-rendering.
const emoteChips = new WeakMap<EmoteEntry, ChipItem>()

function emoteChip(emote: EmoteEntry): ChipItem {
  let chip = emoteChips.get(emote)
  if (!chip) {
    chip = { kind: 'emote', key: `${emote.provider}:${emote.id}`, emote }
    emoteChips.set(emote, chip)
  }
  return chip
}

const subscribeUserEmotes = (listener: () => void) => chatStore.subscribeUserEmotes(listener)
const getUserEmotes = () => chatStore.getUserEmotes()

function endOf(text: string): Selection {
  return { start: text.length, end: text.length }
}

export function ChatComposer({
  ref,
  channelLogin,
  canSend,
  reply,
  onCancelReply,
  onRestoreReply,
  onOpenThread,
  onSent,
  onOpenEmotes,
  onOpenUserCard,
  overlayRef,
}: Props) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const { account, config } = usePeepochat()
  const inputRef = useRef<TextInput>(null)
  const [draft, setDraftState] = useState(() => drafts.get(channelLogin) ?? '')
  const [selection, setSelection] = useState<Selection>(() => endOf(drafts.get(channelLogin) ?? ''))
  const [draftChannel, setDraftChannel] = useState(channelLogin)
  const [commandBusy, setCommandBusy] = useState(false)
  const [modesOpen, setModesOpen] = useState(false)
  const pendingRef = useRef<PendingSend | null>(null)

  if (draftChannel !== channelLogin) {
    const next = drafts.get(channelLogin) ?? ''
    setDraftChannel(channelLogin)
    setDraftState(next)
    setSelection(endOf(next))
    setModesOpen(false)
  }

  const subscribeComposer = useCallback(
    (listener: () => void) => chatStore.subscribeComposer(channelLogin, listener),
    [channelLogin]
  )
  const composer = useSyncExternalStore(subscribeComposer, () => chatStore.getComposerState(channelLogin))

  const setDraft = (value: string) => {
    drafts.set(channelLogin, value)
    setDraftState(value)
  }

  const moveCaret = (caret: number) => {
    setSelection({ start: caret, end: caret })
    requestAnimationFrame(() => inputRef.current?.setSelection(caret, caret))
  }

  useImperativeHandle(ref, () => ({
    insert: (text: string) => {
      const current = drafts.get(channelLogin) ?? ''
      const spacer = current.length > 0 && !current.endsWith(' ') ? ' ' : ''
      const next = `${current}${spacer}${text} `.slice(0, MAX_LENGTH)
      setDraft(next)
      moveCaret(next.length)
    },
    focus: () => inputRef.current?.focus(),
  }))

  // Twitch emotes the user can send, for :completion. They fill in page by page.
  const accountId = account?.id ?? null
  const loadedEmotes = useSyncExternalStore(subscribeUserEmotes, getUserEmotes)
  // This channel's follower emotes only work here, so they're kept apart from the user's own list.
  const followerEmotes = useSyncExternalStore(subscribeUserEmotes, () => chatStore.getFollowerEmotes(channelLogin))
  const baseEmotes = (accountId && loadedEmotes) || NO_EMOTES
  const userEmotes = useMemo(
    () => (followerEmotes.length > 0 ? [...baseEmotes, ...followerEmotes] : baseEmotes),
    [baseEmotes, followerEmotes]
  )

  // The channel on screen now, for callbacks that finish after a switch.
  const liveRef = useRef({ channelLogin, onRestoreReply })
  useEffect(() => {
    liveRef.current = { channelLogin, onRestoreReply }
  })

  // Put a refused message back so it can be fixed and sent again.
  useEffect(
    () =>
      chatStore.onSendOutcome((outcome) => {
        const pending = pendingRef.current
        if (!pending || pending.channel !== outcome.channel) return
        if (Date.now() - pending.at > RESTORE_WINDOW_MS) {
          pendingRef.current = null
          return
        }
        if (outcome.type === 'echo') {
          if (outcome.text === pending.sentText && outcome.isAction === pending.isAction) pendingRef.current = null
          return
        }
        pendingRef.current = null
        // Don't clobber something the user started typing since.
        if (drafts.get(pending.channel)) return
        drafts.set(pending.channel, pending.composerText)
        const current = liveRef.current
        if (current.channelLogin === pending.channel) {
          setDraftState(pending.composerText)
          setSelection(endOf(pending.composerText))
          if (pending.reply) current.onRestoreReply(pending.reply)
        }
      }),
    []
  )

  const nicknameEntries = config.nicknames.entries
  const nicknameByLogin = useMemo(
    () => new Map(nicknameEntries.map((entry) => [entry.login, entry.nickname])),
    [nicknameEntries]
  )
  const loginByNickname = useMemo(
    () => new Map(nicknameEntries.map((entry) => [entry.nickname.toLowerCase(), entry.login])),
    [nicknameEntries]
  )

  // ---------- completion ----------

  const cursor = Math.min(selection.end, draft.length)
  const commandCompletion = useMemo(() => findCommandCompletion(draft, cursor), [draft, cursor])
  const word = useMemo(() => getWordAtCursor(draft, cursor), [draft, cursor])

  const subscribeCatalog = useCallback(
    (listener: () => void) => chatStore.subscribeEmoteCatalog(channelLogin, listener),
    [channelLogin]
  )
  const catalog = useSyncExternalStore(subscribeCatalog, () => chatStore.getEmoteCatalog(channelLogin))
  const emotes = useMemo(() => emoteSearchIndex(userEmotes, catalog), [userEmotes, catalog])
  const inlineEmotesEnabled = config.chat.inlineEmoteSuggestions
  const { blocked } = useChatDisplay()
  // Colons are common in command arguments, so slash commands skip emote completion.
  const emoteCompletionAllowed = word !== null && !draft.startsWith('/')

  // Load (or retry) the user's emotes once there's an account, and again when `:` completion starts.
  const colonActive = emoteCompletionAllowed && word.word.startsWith(':')
  const needsUserEmotes = accountId !== null && loadedEmotes === null
  useEffect(() => {
    if (needsUserEmotes) void chatStore.loadUserEmotes()
  }, [accountId, colonActive, needsUserEmotes])
  // Needs the room id, which arrives with the channel's emotes.
  useEffect(() => {
    if (accountId) void chatStore.loadFollowerEmotes(channelLogin)
  }, [accountId, catalog, channelLogin, colonActive])

  // `:query` opens the full list; the send key picks its first row.
  const colonEmotes = useMemo(
    () => (emoteCompletionAllowed && word ? findEmoteSuggestions(word.word, emotes) : []),
    [emoteCompletionAllowed, emotes, word]
  )

  // Mentions, and quick emote matches for the word being typed. Only mention
  // chips are picked by the send key; emote chips would hijack ordinary words.
  const chips = useMemo((): ChipItem[] => {
    if (!word) return []
    if (word.word.startsWith('@')) {
      const all = chatStore.getChatters(channelLogin)
      const chatters = blocked ? all.filter((chatter) => !blocked(null, chatter.login)) : all
      return findChatterSuggestions(word.word, chatters, nicknameByLogin).map((chatter) => ({
        kind: 'chatter',
        key: chatter.login,
        chatter,
      }))
    }
    if (!inlineEmotesEnabled || !emoteCompletionAllowed) return []
    return findInlineEmoteSuggestions(word.word, emotes).map(emoteChip)
  }, [blocked, channelLogin, emoteCompletionAllowed, emotes, inlineEmotesEnabled, nicknameByLogin, word])
  const chipsPickOnSend = chips[0]?.kind === 'chatter'

  // The send key finishes a half-typed command name rather than sending it.
  const commandToComplete =
    commandCompletion?.kind === 'list' && !commandCompletion.exact ? commandCompletion.commands[0] : null

  const insertAt = (range: TextRange, insert: string) => {
    const applied = replaceRange(draft, range, insert)
    setDraft(applied.value.slice(0, MAX_LENGTH))
    moveCaret(Math.min(applied.caret, MAX_LENGTH))
  }

  const pickChip = (item: ChipItem, range: TextRange) =>
    insertAt(range, item.kind === 'emote' ? item.emote.code : `@${item.chatter.mention}`)

  const pickCommand = (command: ChatCommand) => {
    if (commandCompletion?.kind !== 'list') return
    const applied = replaceRange(draft, commandCompletion.range, `/${command.name}`)
    setDraft(applied.value)
    moveCaret(applied.caret)
  }

  // ---------- sending ----------

  const enabled = canSend && Boolean(channelLogin)
  const banned = composer.block?.kind === 'ban'
  const hasText = draft.trim().length > 0
  const sendable = enabled && !banned && !commandBusy && hasText
  const role = useChatRole(channelLogin)
  const canManageModes = canModerateChannel(account, {
    channelLogin,
    broadcasterId: chatStore.getRoomId(channelLogin),
    role,
  })
  const visibility = config.chat.chatModesVisibility
  const showModesButton =
    enabled && (visibility === 'always' || (visibility === 'when-permitted' && canManageModes))

  const clearDraft = (channel: string) => {
    drafts.set(channel, '')
    if (channel === liveRef.current.channelLogin) {
      setDraftState('')
      setSelection(endOf(''))
    }
  }

  const sendText = (channel: string, composerText: string, text: string, isAction: boolean) => {
    const sentText = applyNicknameMentions(text.replace(/\r?\n/g, ' ').trim(), loginByNickname)
    const result = chatStore.send(channel, sentText, { isAction, replyParentMessageId: reply?.messageId })
    if (!result.ok) {
      if (result.message) {
        chatStore.pushComposerNotice(channel, { id: `${channel}:send-${result.reason}`, message: result.message })
      }
      return
    }
    pendingRef.current = { channel, composerText, sentText, isAction, reply, at: Date.now() }
    void Haptics.selectionAsync()
    clearDraft(channel)
    onSent()
  }

  const runCommand = async (channel: string, text: string) => {
    setCommandBusy(true)
    const result = await runChatCommand(text, {
      account,
      channelLogin: channel,
      broadcasterId: chatStore.getRoomId(channel),
      role,
    })
    setCommandBusy(false)

    if (result.kind === 'me') {
      sendText(channel, text, result.text, true)
    } else if (result.kind === 'open-user-card') {
      clearDraft(channel)
      if (channel === liveRef.current.channelLogin) onOpenUserCard(result.target)
    } else {
      chatStore.pushLocalNotice(channel, result.message, result.level)
      // Keep a failed command so it can be fixed.
      if (result.level === 'info') {
        clearDraft(channel)
        onSent()
      }
    }
  }

  const submit = () => {
    if (!sendable) return
    if (word && chipsPickOnSend) {
      pickChip(chips[0]!, word)
      return
    }
    if (word && colonEmotes.length > 0) {
      insertAt(word, colonEmotes[0]!.code)
      return
    }
    if (commandToComplete) {
      pickCommand(commandToComplete)
      return
    }
    const text = draft.trim()
    if (text.startsWith('/')) {
      void runCommand(channelLogin, text)
    } else {
      sendText(channelLogin, draft, text, false)
    }
  }

  useComposerOverlay(
    overlayRef,
    word && chips.length > 0 ? (
      <SuggestionChips
        items={chips}
        highlightFirst={chipsPickOnSend}
        colors={colors}
        onPick={(item) => pickChip(item, word)}
      />
    ) : null
  )

  const notice = banned ? null : (composer.notices[0] ?? null)
  const placeholder = !canSend
    ? 'Sign in to chat'
    : !channelLogin
      ? 'Add a channel to chat'
      : banned
        ? composer.block!.message
        : 'Send a message...'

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
      <Collapse open={notice !== null} spacing={Spacing.two}>
        {notice ? (
          <ComposerNoticeBanner
            key={notice.id}
            notice={notice}
            queued={composer.notices.length}
            colors={colors}
            onDismiss={(id) => chatStore.dismissComposerNotice(channelLogin, id)}
          />
        ) : null}
      </Collapse>

      <Collapse open={commandCompletion !== null} spacing={Spacing.two}>
        {commandCompletion ? (
          <CommandSuggestions
            completion={commandCompletion}
            highlightFirst={commandToComplete !== null}
            colors={colors}
            onPick={pickCommand}
          />
        ) : null}
      </Collapse>

      <Collapse open={word !== null && colonEmotes.length > 0} spacing={Spacing.two}>
        {word && colonEmotes.length > 0 ? (
          <EmoteSuggestionList emotes={colonEmotes} colors={colors} onPick={(emote) => insertAt(word, emote.code)} />
        ) : null}
      </Collapse>

      <Collapse open={reply !== null} spacing={Spacing.two}>
        {reply ? (
          <ReplyCard
            channelLogin={channelLogin}
            reply={reply}
            onOpenThread={() => onOpenThread(reply)}
            onCancel={onCancelReply}
          />
        ) : null}
      </Collapse>

      <View style={styles.row}>
        <View
          style={[
            styles.inputWrap,
            { borderColor: colors.inputBorder, opacity: enabled && !banned ? 1 : 0.6 },
          ]}>
          <TextInput
            ref={inputRef}
            value={draft}
            onChangeText={setDraft}
            onSelectionChange={(event) => {
              const next = event.nativeEvent.selection
              setSelection((current) =>
                current.start === next.start && current.end === next.end ? current : next
              )
            }}
            placeholder={placeholder}
            placeholderTextColor={colors.textSecondary}
            editable={enabled && !banned}
            maxLength={MAX_LENGTH}
            multiline
            submitBehavior="submit"
            returnKeyType="send"
            onSubmitEditing={submit}
            cursorColor={colors.chatLink}
            selectionColor={colors.primary}
            style={[styles.input, { color: colors.text }]}
          />
          {showModesButton ? (
            <Pressable
              onPress={() => setModesOpen(true)}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Chat modes"
              style={({ pressed }) => [styles.inputButton, styles.modesButton, pressed && { opacity: PressedOpacity.icon }]}>
              <Icon name="chatModes" size={20} color={colors.textSecondary} />
            </Pressable>
          ) : null}
          <Pressable
            onPress={onOpenEmotes}
            disabled={!enabled || banned}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Emotes"
            style={({ pressed }) => [styles.inputButton, pressed && { opacity: PressedOpacity.icon }]}>
            <Icon name="emoji" size={22} color={colors.textSecondary} />
          </Pressable>
        </View>

        <SendButton sendable={sendable} busy={commandBusy} onPress={submit} />

        {draft.length >= COUNTER_THRESHOLD ? (
          <Text
            style={[styles.counter, { color: draft.length >= MAX_LENGTH ? colors.destructive : colors.textSecondary }]}>
            {MAX_LENGTH - draft.length}
          </Text>
        ) : null}
      </View>

      {showModesButton ? (
        <ChatModesSheet
          visible={modesOpen}
          onClose={() => setModesOpen(false)}
          channelLogin={channelLogin}
          canManage={canManageModes}
        />
      ) : null}
    </View>
  )
}

const PRESS_IN = { duration: 90, easing: Easing.out(Easing.quad) }
const RELEASE = { damping: 14, stiffness: 380, mass: 0.6 }

/** Shrinks a little under the finger and springs back on release. */
function SendButton({ sendable, busy, onPress }: { sendable: boolean; busy: boolean; onPress: () => void }) {
  const colors = useTheme()
  const scale = useSharedValue(1)
  const scaleStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }))
  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => scale.set(withTiming(0.88, PRESS_IN))}
      onPressOut={() => scale.set(withSpring(1, RELEASE))}
      disabled={!sendable}
      accessibilityRole="button"
      accessibilityLabel="Send message"
      accessibilityState={{ disabled: !sendable, busy }}>
      {({ pressed }) => (
        <Animated.View
          style={[
            styles.send,
            {
              borderColor: colors.shine,
              experimental_backgroundImage: `linear-gradient(to bottom, ${colors.shineBase}, ${colors.shine}, ${colors.shineBase})`,
              backgroundColor: colors.shineBase,
              opacity: !sendable && !busy ? 0.55 : pressed ? PressedOpacity.filled : 1,
            },
            scaleStyle,
          ]}>
          {busy ? (
            <ActivityIndicator size="small" color={colors.primaryForeground} />
          ) : (
            <Icon name="send" size={20} color={colors.primaryForeground} />
          )}
        </Animated.View>
      )}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: Spacing.three - 4,
    paddingTop: Spacing.two + 2,
    borderTopWidth: StyleSheet.hairlineWidth,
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
  inputButton: {
    width: 40,
    height: CONTROL_HEIGHT - 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modesButton: {
    width: 32,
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
    right: Spacing.two + CONTROL_HEIGHT + 4,
    top: -Spacing.two - 7,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
})
