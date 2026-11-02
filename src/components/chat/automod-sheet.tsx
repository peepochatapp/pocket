import * as Haptics from 'expo-haptics'
import { useCallback, useEffect, useRef, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'

import { CARD_PADDING, CardButton, InfoTile, StatusNote, type CardStatus } from '@/components/cards/card-parts'
import { formatTimestamp, useChatDisplay } from '@/components/chat/chat-display'
import { automodReasonLabel, renderInline } from '@/components/chat/chat-message-row'
import { Icon } from '@/components/ui/icon'
import { Sheet } from '@/components/ui/sheet'
import { ChatMetrics, Fonts, Radius, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useChatRows } from '@/hooks/chat/use-chat'
import { useTheme } from '@/hooks/use-theme'
import { chatStore, type ChatAutomodRow } from '@/lib/chat/chat-store'
import { readableUsernameColor } from '@/lib/chat/username-color'
import { manageHeldAutomodMessage } from '@/lib/twitch/twitch-api'

type Props = {
  channelLogin: string
  /** The held message's row id; null hides the sheet. */
  rowId: string | null
  onClose: () => void
}

type Action = 'ALLOW' | 'DENY'

/** Approve or deny a message AutoMod is holding. */
export function AutomodSheet(props: Props) {
  // Only subscribe to the room while open or animating out.
  const [mounted, setMounted] = useState(props.rowId !== null)
  if (props.rowId !== null && !mounted) setMounted(true)
  const handleDismissed = useCallback(() => setMounted(false), [])
  if (!mounted) return null
  return <AutomodBody {...props} onDismissed={handleDismissed} />
}

function AutomodBody({ channelLogin, rowId, onClose, onDismissed }: Props & { onDismissed: () => void }) {
  const colors = useTheme()
  const display = useChatDisplay()
  const { account } = usePeepochat()
  const rows = useChatRows(channelLogin)
  const [shown, setShown] = useState<ChatAutomodRow | null>(null)
  const [pending, setPending] = useState<Action | null>(null)
  const [error, setError] = useState<CardStatus | null>(null)
  const acting = useRef(false)

  // Follow the live row, so another moderator's decision shows here too. The
  // last copy stays on screen once it leaves chat and while the sheet closes.
  const live = rowId ? rows.find((row): row is ChatAutomodRow => row.kind === 'automod' && row.id === rowId) : undefined
  if (live && live !== shown) setShown(live)
  if (rowId && shown && shown.id !== rowId && !live) setShown(null)
  if (!rowId && error) setError(null)

  // No sheet was shown, so nothing will report a dismissal.
  useEffect(() => {
    if (!rowId && !shown) onDismissed()
  }, [onDismissed, rowId, shown])

  if (!shown) return null
  const { message } = shown
  const handledElsewhere = Boolean(rowId) && !pending && (!live || live.message.status !== 'pending')
  const reason = automodReasonLabel(message)
  const flagged = message.reason?.flagged ?? []
  const level = message.reason?.kind === 'automod' ? message.reason.level : null
  const nameColor = readableUsernameColor(null, message.userName, colors.chatBackground)
  const name = display.nicknames.get(message.userName) ?? message.displayName

  const act = async (action: Action) => {
    if (!account || acting.current) return
    acting.current = true
    setPending(action)
    setError(null)
    try {
      await manageHeldAutomodMessage({
        accessToken: account.accessToken,
        clientId: account.clientId,
        moderatorId: account.id,
        messageId: message.messageId,
        action,
      })
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      // EventSub says so too, but don't wait for it.
      chatStore.resolveAutomod(channelLogin, message.messageId, action === 'ALLOW' ? 'approved' : 'denied')
      onClose()
    } catch (caught) {
      const fallback = action === 'ALLOW' ? "Couldn't approve the message." : "Couldn't deny the message."
      setError({ tone: 'error', text: caught instanceof Error && caught.message ? caught.message : fallback })
    } finally {
      acting.current = false
      setPending(null)
    }
  }

  const statusNote: CardStatus | null = error
    ? error
    : message.status === 'expired'
      ? { tone: 'info', text: 'This message expired before anyone reviewed it.' }
      : handledElsewhere
        ? { tone: 'info', text: 'Another moderator already handled this message.' }
        : null

  return (
    <Sheet visible={rowId !== null} onClose={onClose} onDismissed={onDismissed}>
      <View style={styles.body}>
        <View style={styles.header}>
          <View style={[styles.headerIcon, { backgroundColor: colors.backgroundElement }]}>
            <Icon name="shield" size={22} color={colors.chatAutomod} />
          </View>
          <View style={styles.headerText}>
            <Text style={[styles.title, { color: colors.text }]}>Held by AutoMod</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]} numberOfLines={1}>
              {message.displayName} ·{' '}
              {formatTimestamp(message.receivedAt, display.timestampFormat === 'none' ? '24-hour' : display.timestampFormat)}
            </Text>
          </View>
        </View>

        <View style={[styles.preview, { backgroundColor: colors.backgroundElement, borderLeftColor: colors.chatAutomod }]}>
          <Text style={[styles.previewText, { color: colors.chatMessage }]}>
            <Text style={[styles.previewName, { color: nameColor }]}>{name}</Text>
            <Text style={{ color: colors.chatColon }}>: </Text>
            {renderInline(shown.tokens, colors)}
          </Text>
        </View>

        {reason || flagged.length > 0 ? (
          <View style={styles.pair}>
            {reason ? (
              <InfoTile
                label="Reason"
                value={level !== null ? `${reason} · level ${level}` : reason}
                style={styles.half}
              />
            ) : null}
            {flagged.length > 0 ? <InfoTile label="Flagged" value={flagged.join(', ')} style={styles.half} /> : null}
          </View>
        ) : null}

        {statusNote ? <StatusNote status={statusNote} /> : null}

        {!handledElsewhere && message.status === 'pending' ? (
          <View style={styles.pair}>
            <CardButton
              label="Approve"
              icon="check"
              pending={pending === 'ALLOW'}
              disabled={pending !== null}
              onPress={() => void act('ALLOW')}
              style={styles.half}
            />
            <CardButton
              label="Deny"
              icon="ban"
              destructive
              pending={pending === 'DENY'}
              disabled={pending !== null}
              onPress={() => void act('DENY')}
              style={styles.half}
            />
          </View>
        ) : null}
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  body: {
    paddingHorizontal: CARD_PADDING,
    paddingTop: Spacing.one,
    paddingBottom: Spacing.two,
    gap: Spacing.three - 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three - 4,
  },
  headerIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 18,
    fontFamily: Fonts.bold,
  },
  subtitle: {
    fontSize: 14,
    fontFamily: Fonts.regular,
  },
  preview: {
    borderRadius: Radius.lg,
    borderLeftWidth: 3,
    paddingHorizontal: Spacing.three - 2,
    paddingVertical: Spacing.three - 4,
  },
  previewText: {
    fontSize: ChatMetrics.fontSize + 1,
    lineHeight: 22,
    fontFamily: Fonts.regular,
  },
  previewName: {
    fontFamily: Fonts.semiBold,
  },
  pair: {
    flexDirection: 'row',
    gap: Spacing.three - 4,
  },
  half: {
    flex: 1,
  },
})
