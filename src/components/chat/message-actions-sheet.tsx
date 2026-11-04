import * as Clipboard from 'expo-clipboard'
import * as Haptics from 'expo-haptics'
import { useCallback, useState } from 'react'
import { Alert, StyleSheet, Text, View } from 'react-native'

import {
  CARD_PADDING,
  PageHeader,
  StatusNote,
  type CardStatus,
} from '@/components/cards/card-parts'
import { Sheet } from '@/components/ui/sheet'
import { SheetMenu, type SheetMenuItem } from '@/components/ui/sheet-menu'
import { ChatMetrics, Fonts, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useChatRole } from '@/hooks/chat/use-chat'
import { useTheme } from '@/hooks/use-theme'
import { chatStore, type ChatMessageRow } from '@/lib/chat/chat-store'
import { hasScope, moderationAccess, TIMEOUT_PRESETS } from '@/lib/chat/moderation'
import { banTwitchUser, deleteTwitchChatMessage } from '@/lib/twitch/twitch-api'
import { showSnackbar } from '@/lib/ui/snackbar'

const DELETE_SCOPE = 'moderator:manage:chat_messages'

type Props = {
  /** The long-pressed message; null hides the sheet. */
  row: ChatMessageRow | null
  channelLogin: string
  canSend: boolean
  onClose: () => void
  onReply: (row: ChatMessageRow) => void
  onMention: (displayName: string) => void
}

type Page = 'main' | 'timeout'

type Shown = { row: ChatMessageRow; channelLogin: string }

/** What you can do with a long-pressed message, per the quick action settings. */
export function MessageActionsSheet({ row, channelLogin, ...rest }: Props) {
  // Keep the last message (and its channel) while the sheet animates out.
  const [shown, setShown] = useState<Shown | null>(row ? { row, channelLogin } : null)
  if (row && row !== shown?.row) {
    setShown({ row, channelLogin })
  }
  const handleDismissed = useCallback(() => setShown(null), [])
  if (!shown) return null
  return (
    <MessageActionsBody
      {...rest}
      shown={shown}
      visible={row !== null}
      onDismissed={handleDismissed}
    />
  )
}

function MessageActionsBody({
  shown: { row: shown, channelLogin },
  visible,
  canSend,
  onClose,
  onReply,
  onMention,
  onDismissed,
}: Omit<Props, 'row' | 'channelLogin'> & { shown: Shown; visible: boolean; onDismissed: () => void }) {
  const colors = useTheme()
  const { account, config } = usePeepochat()
  const quickActions = config.chat.messageQuickActions
  const role = useChatRole(channelLogin)
  const [page, setPage] = useState<Page>('main')
  const [pending, setPending] = useState(false)
  const [status, setStatus] = useState<CardStatus | null>(null)
  const [shownRow, setShownRow] = useState(shown)
  const [wasVisible, setWasVisible] = useState(visible)

  // Start fresh for a new message, and on every reopen.
  if (shownRow !== shown || (visible && !wasVisible)) {
    setShownRow(shown)
    setPage('main')
    setStatus(null)
  }
  if (wasVisible !== visible) setWasVisible(visible)

  const { message } = shown
  const name = message.displayName || message.userName
  const self = account?.login.toLowerCase() ?? ''
  const author = message.userName.toLowerCase()
  const isBroadcaster = self === channelLogin || Boolean(role?.isBroadcaster)
  const isModerator = isBroadcaster || Boolean(role?.isModerator)
  const canDelete =
    quickActions.deleteEnabled &&
    !shown.deleted &&
    isModerator &&
    hasScope(account, DELETE_SCOPE) &&
    // Twitch won't delete the broadcaster's or another moderator's messages.
    (author === self || (author !== channelLogin && !message.flags.isBroadcaster && !message.flags.isModerator))
  const access = moderationAccess({
    account,
    channelLogin,
    self: role,
    target: { userId: message.userId, login: author, isModerator: message.flags.isModerator },
  })
  const canBan = access.canBan && Boolean(message.userId)

  /** Runs a moderation call; closes on success, shows the error in the sheet otherwise. */
  const run = async (action: (auth: { broadcasterId: string; moderatorId: string; accessToken: string; clientId: string }) => Promise<void>, fallback: string) => {
    const broadcasterId = chatStore.getRoomId(channelLogin)
    if (pending || !account || !broadcasterId) return
    setPending(true)
    setStatus(null)
    try {
      await action({ broadcasterId, moderatorId: account.id, accessToken: account.accessToken, clientId: account.clientId })
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      onClose()
    } catch (error) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      setPage('main')
      setStatus({ tone: 'error', text: error instanceof Error && error.message ? error.message : fallback })
    } finally {
      setPending(false)
    }
  }

  const timeout = (seconds: number) =>
    void run(
      (auth) => banTwitchUser({ ...auth, userId: message.userId!, durationSeconds: seconds }),
      `Couldn't time out ${name}.`
    )

  const confirmBan = () =>
    Alert.alert(`Ban ${name}?`, `They won't be able to chat in ${channelLogin} until pardoned.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Ban',
        style: 'destructive',
        onPress: () => void run((auth) => banTwitchUser({ ...auth, userId: message.userId! }), `Couldn't ban ${name}.`),
      },
    ])

  const items: SheetMenuItem[] = []
  if (canSend && !shown.deleted) {
    if (quickActions.replyEnabled) {
      items.push({ key: 'reply', label: 'Reply', icon: 'reply', onPress: () => onReply(shown) })
    }
    items.push({ key: 'mention', label: `Mention @${name}`, icon: 'mention', onPress: () => onMention(name) })
  }
  if (quickActions.copyEnabled) {
    items.push({
      key: 'copy',
      label: 'Copy message',
      icon: 'copy',
      onPress: () => {
        onClose()
        void Clipboard.setStringAsync(message.text)
        showSnackbar({ message: 'Message copied', icon: 'copy' })
      },
    })
  }
  // Moderation goes in the footer tray, apart from the everyday actions.
  const modItems: SheetMenuItem[] = []
  if (canDelete) {
    modItems.push({
      key: 'delete',
      label: 'Delete message',
      icon: 'delete',
      destructive: true,
      onPress: () =>
        void run(
          (auth) => deleteTwitchChatMessage({ ...auth, messageId: message.id }),
          "Couldn't delete the message."
        ),
    })
  }
  if (quickActions.timeoutEnabled && canBan) {
    modItems.push({ key: 'timeout', label: `Timeout ${name}`, icon: 'timer', onPress: () => setPage('timeout') })
  }
  if (quickActions.banEnabled && canBan) {
    modItems.push({ key: 'ban', label: `Ban ${name}`, icon: 'ban', destructive: true, onPress: confirmBan })
  }
  const tray =
    page === 'main' && modItems.length > 0 ? (
      <>
        {status ? <StatusNote status={status} /> : null}
        <View style={styles.trayMenu}>
          <SheetMenu items={modItems} />
        </View>
      </>
    ) : null

  return (
    <Sheet visible={visible} onClose={onClose} onDismissed={onDismissed} footer={tray}>
      {page === 'main' ? (
        <>
          <View style={styles.preview}>
            <Text style={[styles.previewName, { color: colors.text }]}>{name}</Text>
            <Text style={[styles.previewText, { color: colors.textSecondary }]} numberOfLines={3}>
              {message.text}
            </Text>
          </View>
          {items.length > 0 ? <SheetMenu items={items} /> : null}
        </>
      ) : (
        <View>
          <PageHeader title={`Timeout ${name}`} onBack={() => setPage('main')} />
          <SheetMenu
            items={TIMEOUT_PRESETS.map((preset) => ({
              key: preset.short,
              label: preset.label,
              icon: 'timer',
              onPress: () => timeout(preset.seconds),
            }))}
          />
        </View>
      )}
    </Sheet>
  )
}

const styles = StyleSheet.create({
  // Line the rows up with the menu above, which isn't inset by the tray.
  trayMenu: {
    marginHorizontal: -CARD_PADDING,
  },
  preview: {
    paddingHorizontal: Spacing.four - 4,
    paddingBottom: Spacing.two,
    gap: 2,
  },
  previewName: {
    fontSize: 15,
    fontFamily: Fonts.semiBold,
  },
  previewText: {
    fontSize: ChatMetrics.fontSize,
    lineHeight: ChatMetrics.lineHeight,
    fontFamily: Fonts.regular,
  },
})
