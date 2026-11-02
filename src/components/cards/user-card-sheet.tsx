import * as Clipboard from 'expo-clipboard'
import * as Haptics from 'expo-haptics'
import { Image } from 'expo-image'
import * as WebBrowser from 'expo-web-browser'
import { useMemo, useState, useSyncExternalStore } from 'react'
import { Alert, Linking, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'

import {
  CARD_PADDING,
  CardButton,
  CircleButton,
  InfoTile,
  PageHeader,
  StatusNote,
  type CardStatus,
} from '@/components/cards/card-parts'
import { renderInline } from '@/components/chat/chat-message-row'
import { Sheet, SheetScrollable } from '@/components/ui/sheet'
import { SheetMenu, type SheetMenuItem } from '@/components/ui/sheet-menu'
import { ChatMetrics, Fonts, Radius, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useChatMeta } from '@/hooks/chat/use-chat'
import { useUserCard, type UserCardData } from '@/hooks/chat/use-user-card'
import { useTheme } from '@/hooks/use-theme'
import { chatStore, type ChatMessageRow } from '@/lib/chat/chat-store'
import {
  chatlogsUserUrl,
  moderationAccess,
  TIMEOUT_PRESETS,
  twitchChannelUrl,
} from '@/lib/chat/moderation'
import type { UserCardTarget } from '@/lib/chat/user-card'
import { blockedUsers, canManageBlockedUsers } from '@/lib/twitch/blocked-users'
import {
  banTwitchUser,
  setTwitchModerator,
  setTwitchVip,
  TwitchApiError,
  unbanTwitchUser,
} from '@/lib/twitch/twitch-api'

type Page = 'main' | 'timeout' | 'more' | 'messages'

type Props = {
  /** The user to show; null hides the card. */
  target: UserCardTarget | null
  channelLogin: string
  onClose: () => void
  /** Adds "@name" to the composer. Omit where there's no composer. */
  onMention?: (displayName: string) => void
}

const BANNER_HEIGHT = 168
const AVATAR_SIZE = 72

const dateFormat = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' })

function formatDate(iso: string) {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? null : dateFormat.format(date)
}

function formatTime(iso: string) {
  const date = new Date(iso)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

function subscriptionLabel(data: UserCardData): string | null {
  if (data.subageFailed) return 'Unavailable'
  if (data.subage === undefined) return null
  if (!data.subage) return 'Not subscribed'
  if (data.subage.statusHidden) return 'Hidden'
  const months = data.subage.cumulative?.months ?? 0
  const tier = data.subage.meta?.tier
  if (data.subage.meta) {
    const prefix = data.subage.meta.type === 'prime' ? 'Prime' : tier ? `Tier ${tier}` : 'Subscribed'
    return months > 0 ? `${prefix} · ${plural(months, 'month')}` : prefix
  }
  return months > 0 ? `Expired · ${plural(months, 'month')}` : 'Not subscribed'
}

function errorText(error: unknown, fallback: string) {
  if (error instanceof TwitchApiError && error.status === 401) {
    return 'Twitch rejected the request. Try signing out and back in.'
  }
  return error instanceof Error && error.message ? error.message : fallback
}

/** Profile, sub status and moderation tools for one chatter. */
export function UserCardSheet({ target, channelLogin, onClose, onMention }: Props) {
  const colors = useTheme()
  const { account } = usePeepochat()
  const meta = useChatMeta()
  const [shown, setShown] = useState(target)
  const [page, setPage] = useState<Page>('main')
  const [status, setStatus] = useState<CardStatus | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const blockList = useSyncExternalStore(blockedUsers.subscribe, blockedUsers.getSnapshot)

  // Keep the last user on screen while the sheet animates out.
  if (target && target !== shown) {
    setShown(target)
    setPage('main')
    setStatus(null)
  }

  const card = useUserCard(shown, channelLogin)

  if (!shown) return null

  const profile = card.profile
  const displayName = profile?.displayName || shown.displayName
  const login = profile?.login || shown.login
  const userId = profile?.id ?? shown.userId
  const isModerator = card.roles?.isModerator ?? shown.isModerator
  const isVip = card.roles?.isVip ?? shown.isVip
  const access = moderationAccess({
    account,
    channelLogin,
    self: meta.roles[channelLogin] ?? null,
    target: { userId, login, isModerator },
  })
  const createdAt = profile ? formatDate(profile.createdAt) : null

  const isSelf = Boolean(account && userId === account.id)
  const isBlocked = Boolean(userId && blockList.ids.has(userId)) || blockList.logins.has(login.toLowerCase())

  /** `inChannel`: the action needs the channel's id, which arrives with its first message. */
  const run = async (key: string, action: () => Promise<void>, success: string, inChannel = true) => {
    if (pending) return
    const broadcasterId = chatStore.getRoomId(channelLogin)
    if (!account || !userId || (inChannel && !broadcasterId)) {
      setStatus({ tone: 'error', text: 'Still loading this user. Try again in a moment.' })
      return
    }
    setPending(key)
    setStatus(null)
    try {
      await action()
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      setStatus({ tone: 'success', text: success })
      card.reload()
    } catch (error) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      setStatus({ tone: 'error', text: errorText(error, 'That didn’t work. Try again.') })
    } finally {
      setPending(null)
    }
  }

  const auth = () => ({
    broadcasterId: chatStore.getRoomId(channelLogin)!,
    moderatorId: account!.id,
    userId: userId!,
    accessToken: account!.accessToken,
    clientId: account!.clientId,
  })

  const timeout = (seconds: number, label: string) => {
    setPage('main')
    void run(
      'timeout',
      () => banTwitchUser({ ...auth(), durationSeconds: seconds }),
      `${displayName} was timed out for ${label}.`
    )
  }

  const confirmBan = () =>
    Alert.alert(`Ban ${displayName}?`, `They won't be able to chat in ${channelLogin} until pardoned.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Ban',
        style: 'destructive',
        onPress: () => void run('ban', () => banTwitchUser(auth()), `${displayName} was banned.`),
      },
    ])

  const pardon = () =>
    void run(
      'pardon',
      async () => {
        try {
          await unbanTwitchUser(auth())
        } catch (error) {
          // 400: they weren't banned or timed out. Nothing to undo.
          if (error instanceof TwitchApiError && error.status === 400) {
            throw new Error(`${displayName} isn't banned or timed out.`)
          }
          throw error
        }
      },
      `${displayName} was pardoned.`
    )

  const openUrl = (url: string, inApp = false) => {
    onClose()
    if (inApp) void WebBrowser.openBrowserAsync(url).catch(() => {})
    else void Linking.openURL(url).catch(() => {})
  }

  const copy = (value: string, what: string) => {
    void Clipboard.setStringAsync(value)
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    setPage('main')
    setStatus({ tone: 'info', text: `Copied ${what}.` })
  }

  const setBlocked = (blocked: boolean) =>
    void run(
      blocked ? 'block' : 'unblock',
      () => blockedUsers.setBlocked(account!, { id: userId!, login }, blocked),
      blocked ? `${displayName} is blocked.` : `${displayName} is unblocked.`,
      false
    )

  const confirmBlock = () =>
    Alert.alert(
      `Block ${displayName}?`,
      "They won't be able to whisper you, and their messages are hidden in chat while Hide blocked users is on.",
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Block', style: 'destructive', onPress: () => setBlocked(true) },
      ]
    )

  const moreItems: SheetMenuItem[] = []
  if (onMention) {
    moreItems.push({
      key: 'mention',
      label: `Mention @${displayName}`,
      icon: 'mention',
      onPress: () => {
        onClose()
        onMention(displayName)
      },
    })
  }
  moreItems.push(
    { key: 'twitch', label: 'Open channel on Twitch', icon: 'open', onPress: () => openUrl(twitchChannelUrl(login)) },
    {
      key: 'logs',
      label: 'View chatlogs',
      icon: 'logs',
      onPress: () => openUrl(chatlogsUserUrl(channelLogin, login), true),
    },
    { key: 'copy-name', label: 'Copy username', icon: 'copy', onPress: () => copy(login, 'username') }
  )
  if (userId) {
    moreItems.push({ key: 'copy-id', label: 'Copy user ID', icon: 'id', onPress: () => copy(userId, 'user ID') })
  }
  if (!isSelf && userId && canManageBlockedUsers(account)) {
    moreItems.push({
      key: 'block',
      label: isBlocked ? 'Unblock user' : 'Block user',
      icon: isBlocked ? 'unblockUser' : 'blockUser',
      destructive: !isBlocked,
      onPress: () => {
        setPage('main')
        if (isBlocked) setBlocked(false)
        else confirmBlock()
      },
    })
  }
  if (access.canManageMods) {
    moreItems.push({
      key: 'mod',
      label: isModerator ? 'Remove moderator' : 'Make moderator',
      icon: isModerator ? 'removeMod' : 'addMod',
      destructive: isModerator,
      onPress: () => {
        setPage('main')
        void run(
          'mod',
          () => setTwitchModerator({ ...auth(), moderator: !isModerator }),
          isModerator ? `${displayName} is no longer a moderator.` : `${displayName} is now a moderator.`
        )
      },
    })
  }
  if (access.canManageVips) {
    moreItems.push({
      key: 'vip',
      label: isVip ? 'Remove VIP' : 'Make VIP',
      icon: 'vip',
      destructive: isVip,
      onPress: () => {
        setPage('main')
        void run(
          'vip',
          () => setTwitchVip({ ...auth(), vip: !isVip }),
          isVip ? `${displayName} is no longer a VIP.` : `${displayName} is now a VIP.`
        )
      },
    })
  }

  const banner =
    page === 'main' ? (
      <View style={styles.banner}>
        {card.bannerUrl ? (
          <Image
            source={card.bannerUrl}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            blurRadius={2}
            cachePolicy="memory-disk"
            transition={150}
          />
        ) : (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.shineBase, opacity: 0.45 }]} />
        )}
        <View
          style={[
            StyleSheet.absoluteFill,
            {
              experimental_backgroundImage: `linear-gradient(to bottom, rgba(0, 0, 0, 0.35) 0%, ${colors.background} 100%)`,
            },
          ]}
        />
      </View>
    ) : null

  return (
    <Sheet visible={target !== null} onClose={onClose} maxHeight="90%" background={banner}>
      {page === 'main' ? (
        <SheetScrollable>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.main} bounces={false}>
            <View style={styles.header}>
              <View style={styles.identity}>
                {profile?.profileImageUrl ? (
                  <Image
                    source={profile.profileImageUrl}
                    style={[styles.avatar, { borderColor: colors.background }]}
                    cachePolicy="memory-disk"
                    transition={120}
                  />
                ) : (
                  <View
                    style={[
                      styles.avatar,
                      styles.avatarFallback,
                      { borderColor: colors.background, backgroundColor: colors.backgroundSelected },
                    ]}>
                    <Text style={[styles.avatarInitials, { color: colors.text }]}>
                      {displayName.slice(0, 2).toUpperCase()}
                    </Text>
                  </View>
                )}
                <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>
                  {displayName}
                </Text>
              </View>
              <View style={styles.headerActions}>
                <CircleButton icon="search" label="Messages from this user" onPress={() => setPage('messages')} />
                <CircleButton icon="more" label="More options" onPress={() => setPage('more')} />
              </View>
            </View>

            {card.profileError && !profile ? (
              <View style={styles.errorBlock}>
                <StatusNote status={{ tone: 'error', text: card.profileError }} />
                <CardButton label="Try again" icon="refresh" onPress={card.reload} />
              </View>
            ) : (
              <>
                {profile?.description ? <InfoTile label="Bio" value={profile.description} /> : null}
                <View style={styles.pair}>
                  <InfoTile label="Created" value={profile ? (createdAt ?? 'Unknown') : null} style={styles.half} />
                  <InfoTile label="Subscription" value={subscriptionLabel(card)} style={styles.half} />
                </View>
              </>
            )}

            {status ? <StatusNote status={status} /> : null}

            {access.canBan ? (
              <View style={styles.section}>
                <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>Moderation actions</Text>
                <CardButton
                  label="Timeout user"
                  icon="timer"
                  trailing="chevronRight"
                  pending={pending === 'timeout'}
                  onPress={() => setPage('timeout')}
                />
                <View style={styles.pair}>
                  <CardButton
                    label="Ban user"
                    icon="ban"
                    destructive
                    pending={pending === 'ban'}
                    onPress={confirmBan}
                    style={styles.half}
                  />
                  <CardButton
                    label="Pardon user"
                    icon="pardon"
                    pending={pending === 'pardon'}
                    onPress={pardon}
                    style={styles.half}
                  />
                </View>
              </View>
            ) : access.needsReauth ? (
              <StatusNote
                status={{
                  tone: 'info',
                  text: 'Sign out and back in to use moderation tools. Pocket needs a few new Twitch permissions.',
                }}
              />
            ) : null}
          </ScrollView>
        </SheetScrollable>
      ) : null}

      {page === 'timeout' ? (
        <View>
          <PageHeader title={`Timeout ${displayName}`} onBack={() => setPage('main')} />
          <SheetMenu
            items={TIMEOUT_PRESETS.map((preset) => ({
              key: preset.short,
              label: preset.label,
              icon: 'timer',
              onPress: () => timeout(preset.seconds, preset.label),
            }))}
          />
        </View>
      ) : null}

      {page === 'more' ? (
        <View>
          <PageHeader title={displayName} onBack={() => setPage('main')} />
          <SheetMenu items={moreItems} />
        </View>
      ) : null}

      {page === 'messages' ? (
        <UserMessages
          channelLogin={channelLogin}
          login={login}
          displayName={displayName}
          onBack={() => setPage('main')}
        />
      ) : null}
    </Sheet>
  )
}

/** The user's messages still in this channel's chat buffer, with a filter. */
function UserMessages({
  channelLogin,
  login,
  displayName,
  onBack,
}: {
  channelLogin: string
  login: string
  displayName: string
  onBack: () => void
}) {
  const colors = useTheme()
  const [query, setQuery] = useState('')
  // A snapshot is enough; the page is only open briefly.
  const [rows] = useState<ChatMessageRow[]>(() => chatStore.getUserRows(channelLogin, login))
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return needle ? rows.filter((row) => row.message.text.toLowerCase().includes(needle)) : rows
  }, [query, rows])

  return (
    <View style={styles.messagesPage}>
      <PageHeader
        title={`Messages from ${displayName}`}
        onBack={onBack}
        trailing={
          <Text style={[styles.count, { color: colors.textSecondary }]}>{rows.length}</Text>
        }
      />
      {rows.length > 0 ? (
        <View
          style={[
            styles.search,
            { backgroundColor: colors.backgroundElement, borderColor: colors.chromeButtonBorder },
          ]}>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search messages"
            placeholderTextColor={colors.textSecondary}
            autoCapitalize="none"
            autoCorrect={false}
            cursorColor={colors.chatLink}
            style={[styles.searchInput, { color: colors.text }]}
          />
        </View>
      ) : null}
      <SheetScrollable>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.messageList}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag">
          {filtered.length === 0 ? (
            <Text style={[styles.empty, { color: colors.textSecondary }]}>
              {rows.length === 0
                ? `${displayName} hasn't said anything in the loaded chat history.`
                : 'No messages match that search.'}
            </Text>
          ) : (
            filtered.map((row) => (
              <View
                key={row.id}
                style={[
                  styles.message,
                  { backgroundColor: colors.backgroundElement },
                  row.deleted && styles.deleted,
                ]}>
                <Text style={[styles.messageText, { color: colors.chatMessage }]}>
                  <Text style={[styles.messageTime, { color: colors.chatTimestamp }]}>
                    {formatTime(row.message.receivedAt)}{' '}
                  </Text>
                  {renderInline(row.tokens, colors)}
                </Text>
              </View>
            ))
          )}
        </ScrollView>
      </SheetScrollable>
    </View>
  )
}

const styles = StyleSheet.create({
  scroll: {
    flexShrink: 1,
  },
  main: {
    paddingHorizontal: CARD_PADDING,
    paddingBottom: Spacing.two,
    gap: Spacing.three - 4,
  },
  banner: {
    height: BANNER_HEIGHT,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Spacing.three - 4,
    paddingTop: BANNER_HEIGHT - AVATAR_SIZE - Spacing.five,
    marginBottom: Spacing.one,
  },
  identity: {
    flex: 1,
    gap: Spacing.one,
  },
  avatar: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_SIZE / 2,
    borderWidth: 3,
  },
  avatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    fontSize: 22,
    fontFamily: Fonts.semiBold,
  },
  name: {
    fontSize: 22,
    fontFamily: Fonts.bold,
  },
  headerActions: {
    flexDirection: 'row',
    gap: Spacing.three - 4,
    paddingBottom: 2,
  },
  pair: {
    flexDirection: 'row',
    gap: Spacing.three - 4,
  },
  half: {
    flex: 1,
  },
  errorBlock: {
    gap: Spacing.three - 4,
  },
  section: {
    gap: Spacing.three - 4,
    marginTop: Spacing.one,
  },
  sectionLabel: {
    fontSize: 15,
    fontFamily: Fonts.medium,
    marginLeft: Spacing.three - 4,
  },
  messagesPage: {
    flexShrink: 1,
    minHeight: 280,
  },
  count: {
    fontSize: 14,
    fontFamily: Fonts.medium,
    marginRight: Spacing.two,
  },
  search: {
    height: 42,
    borderRadius: Radius.md,
    borderWidth: 1,
    paddingHorizontal: Spacing.three - 4,
    marginHorizontal: CARD_PADDING,
    marginBottom: Spacing.two,
    justifyContent: 'center',
  },
  searchInput: {
    fontSize: 15,
    fontFamily: Fonts.regular,
    paddingVertical: 0,
  },
  messageList: {
    paddingHorizontal: CARD_PADDING,
    paddingBottom: Spacing.two,
    gap: Spacing.two,
  },
  message: {
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.three - 4,
    paddingVertical: Spacing.two,
  },
  messageText: {
    fontSize: ChatMetrics.fontSize,
    fontFamily: Fonts.regular,
  },
  messageTime: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  deleted: {
    opacity: 0.45,
  },
  empty: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: Fonts.regular,
    textAlign: 'center',
    paddingVertical: Spacing.four,
  },
})
