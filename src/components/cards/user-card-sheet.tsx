import * as Clipboard from 'expo-clipboard'
import * as Haptics from 'expo-haptics'
import { Image } from 'expo-image'
import * as WebBrowser from 'expo-web-browser'
import { useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Alert, Linking, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native'
import Animated, { Extrapolation, interpolate, useAnimatedStyle, useSharedValue } from 'react-native-reanimated'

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
import { Sheet, SheetScrollable, useSheetExpansion } from '@/components/ui/sheet'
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

// Dragging the card taller moves the header from the resting layout (avatar
// and name on the left, buttons beside the name) to the expanded one (taller
// banner, buttons in the top corner, bigger avatar and name centered).
// Positions are from the top of the scroll content.
const EXPANDED_BANNER_HEIGHT = 212
const EXPANDED_AVATAR_SIZE = 84
const NAME_LINE_HEIGHT = 28
const NAME_SCALE = 26 / 22
const AVATAR_TOP = BANNER_HEIGHT - AVATAR_SIZE - Spacing.five
const EXPANDED_AVATAR_TOP = 150
const NAME_TOP = AVATAR_TOP + AVATAR_SIZE + Spacing.one
const EXPANDED_NAME_TOP = 246
/** Buttons sit level with the bottom of the name at rest. */
const BUTTONS_TOP = NAME_TOP + NAME_LINE_HEIGHT - 48 - 2
const HEADER_HEIGHT = NAME_TOP + NAME_LINE_HEIGHT + Spacing.one
const EXPANDED_HEADER_HEIGHT = 290
/** Room kept clear of the buttons for the name at rest. */
const NAME_INSET = 48 * 2 + (Spacing.three - 4) * 2
const TILE_GAP = Spacing.three - 4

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

  const banner = page === 'main' ? <UserCardBanner url={card.bannerUrl} /> : null

  return (
    <Sheet visible={target !== null} onClose={onClose} maxHeight="90%" expandable background={banner}>
      {page === 'main' ? (
        <SheetScrollable>
          <ScrollView style={styles.mainScroll} contentContainerStyle={styles.main} bounces={false}>
            <UserCardHeader
              displayName={displayName}
              avatarUrl={profile?.profileImageUrl}
              onSearch={() => setPage('messages')}
              onMore={() => setPage('more')}
            />

            {card.profileError && !profile ? (
              <View style={styles.errorBlock}>
                <StatusNote status={{ tone: 'error', text: card.profileError }} />
                <CardButton label="Try again" icon="refresh" onPress={card.reload} />
              </View>
            ) : (
              <>
                {profile?.description ? <InfoTile label="Bio" value={profile.description} /> : null}
                <InfoPair
                  first={<InfoTile label="Created" value={profile ? (createdAt ?? 'Unknown') : null} />}
                  second={<InfoTile label="Subscription" value={subscriptionLabel(card)} />}
                />
              </>
            )}

            {status ? <StatusNote status={status} /> : null}

            {access.canBan ? (
              <View style={styles.actions}>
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

/**
 * The banner never changes size, since resizing the blurred image and the
 * gradient every frame makes them flicker. Instead the fade into the sheet
 * and the solid cover below it slide down together as one piece, so the
 * edge between them can never open up.
 */
function UserCardBanner({ url }: { url: string | null | undefined }) {
  const colors = useTheme()
  const progress = useSheetExpansion()
  const fadeStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: progress.get() * (EXPANDED_BANNER_HEIGHT - BANNER_HEIGHT) }],
  }))
  return (
    <View style={styles.banner}>
      {url ? (
        <Image
          source={url}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          blurRadius={2}
          cachePolicy="memory-disk"
          transition={150}
        />
      ) : (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.shineBase, opacity: 0.45 }]} />
      )}
      <View style={[StyleSheet.absoluteFill, styles.bannerShade]} />
      <Animated.View style={[styles.bannerFade, fadeStyle]}>
        <View
          style={[
            styles.bannerFadeGradient,
            { experimental_backgroundImage: `linear-gradient(to bottom, transparent 0%, ${colors.background} 100%)` },
          ]}
        />
        <View style={[styles.bannerCover, { backgroundColor: colors.background }]} />
      </Animated.View>
    </View>
  )
}

/** Avatar, name and header buttons, moving between the resting and expanded layouts. */
function UserCardHeader({
  displayName,
  avatarUrl,
  onSearch,
  onMore,
}: {
  displayName: string
  avatarUrl: string | undefined
  onSearch: () => void
  onMore: () => void
}) {
  const colors = useTheme()
  const progress = useSheetExpansion()
  const width = useSharedValue(0)
  const nameWidth = useSharedValue(0)

  const headerStyle = useAnimatedStyle(() => ({
    height: interpolate(progress.get(), [0, 1], [HEADER_HEIGHT, EXPANDED_HEADER_HEIGHT]),
  }))

  // The avatar is drawn at its expanded size and scaled down at rest, so it
  // stays sharp. Scaling is about its center, hence the offsets.
  const avatarStyle = useAnimatedStyle(() => {
    const p = progress.get()
    const shrink = (EXPANDED_AVATAR_SIZE - AVATAR_SIZE) / 2
    return {
      transform: [
        { translateX: interpolate(p, [0, 1], [-shrink, (width.get() - EXPANDED_AVATAR_SIZE) / 2]) },
        { translateY: interpolate(p, [0, 1], [AVATAR_TOP - shrink, EXPANDED_AVATAR_TOP]) },
        { scale: interpolate(p, [0, 1], [AVATAR_SIZE / EXPANDED_AVATAR_SIZE, 1]) },
      ],
    }
  })

  const nameStyle = useAnimatedStyle(() => {
    const p = progress.get()
    return {
      transform: [
        { translateX: p * ((width.get() - nameWidth.get()) / 2) },
        { translateY: p * (EXPANDED_NAME_TOP - NAME_TOP) },
        { scale: interpolate(p, [0, 1], [1, NAME_SCALE]) },
      ],
    }
  })

  const buttonsStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: interpolate(progress.get(), [0, 1], [BUTTONS_TOP, 0]) }],
  }))

  return (
    <Animated.View style={headerStyle} onLayout={(event) => width.set(event.nativeEvent.layout.width)}>
      <Animated.View style={[styles.avatarSlot, avatarStyle]}>
        {avatarUrl ? (
          <Image
            source={avatarUrl}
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
      </Animated.View>
      <View style={styles.nameSlot} pointerEvents="none">
        <Animated.Text
          style={[styles.name, { color: colors.text }, nameStyle]}
          numberOfLines={1}
          onLayout={(event) => nameWidth.set(event.nativeEvent.layout.width)}>
          {displayName}
        </Animated.Text>
      </View>
      <Animated.View style={[styles.headerActions, buttonsStyle]}>
        <CircleButton icon="search" label="Messages from this user" onPress={onSearch} />
        <CircleButton icon="more" label="More options" onPress={onMore} />
      </Animated.View>
    </Animated.View>
  )
}

/**
 * Two info tiles side by side, which become full-width rows as the card is
 * dragged open: over the first half of the drag the second tile drops below
 * the first, and over the second half both widen. They never overlap.
 */
function InfoPair({ first, second }: { first: ReactNode; second: ReactNode }) {
  const progress = useSheetExpansion()
  const window = useWindowDimensions()
  // A close guess until the row is measured.
  const width = useSharedValue(window.width - CARD_PADDING * 2)
  const firstHeight = useSharedValue(0)
  const secondHeight = useSharedValue(0)

  const firstStyle = useAnimatedStyle(() => {
    const full = width.get()
    const half = (full - TILE_GAP) / 2
    return {
      width: interpolate(progress.get(), [0.5, 1], [half, full], Extrapolation.CLAMP),
    }
  })

  const secondStyle = useAnimatedStyle(() => {
    const p = progress.get()
    const full = width.get()
    const half = (full - TILE_GAP) / 2
    const above = firstHeight.get()
    const own = secondHeight.get()
    // Side by side, the second tile is pulled up into the first one's row.
    // Pulling it up by the shorter height keeps the row as tall as the taller
    // tile; the translate lines its top up with the first tile's.
    const overlap = Math.min(above, own)
    return {
      width: interpolate(p, [0.5, 1], [half, full], Extrapolation.CLAMP),
      marginTop: interpolate(p, [0, 0.5], [-overlap, TILE_GAP], Extrapolation.CLAMP),
      transform: [
        { translateX: interpolate(p, [0.5, 1], [half + TILE_GAP, 0], Extrapolation.CLAMP) },
        { translateY: interpolate(p, [0, 0.5], [overlap - above, 0], Extrapolation.CLAMP) },
      ],
    }
  })

  return (
    <View onLayout={(event) => width.set(event.nativeEvent.layout.width)}>
      <Animated.View style={firstStyle} onLayout={(event) => firstHeight.set(event.nativeEvent.layout.height)}>
        {first}
      </Animated.View>
      <Animated.View style={secondStyle} onLayout={(event) => secondHeight.set(event.nativeEvent.layout.height)}>
        {second}
      </Animated.View>
    </View>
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
  mainScroll: {
    flexShrink: 1,
    flexGrow: 1,
  },
  main: {
    flexGrow: 1,
    paddingHorizontal: CARD_PADDING,
    paddingBottom: Spacing.two,
    gap: Spacing.three - 4,
  },
  banner: {
    height: EXPANDED_BANNER_HEIGHT,
  },
  bannerShade: {
    experimental_backgroundImage: 'linear-gradient(to bottom, rgba(0, 0, 0, 0.35) 0%, transparent 100%)',
  },
  bannerFade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  bannerFadeGradient: {
    height: BANNER_HEIGHT,
  },
  // Tall enough to hide the rest of the banner below the fade.
  bannerCover: {
    height: EXPANDED_BANNER_HEIGHT,
  },
  avatarSlot: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  avatar: {
    width: EXPANDED_AVATAR_SIZE,
    height: EXPANDED_AVATAR_SIZE,
    borderRadius: EXPANDED_AVATAR_SIZE / 2,
    borderWidth: 3,
  },
  avatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    fontSize: 26,
    fontFamily: Fonts.semiBold,
  },
  nameSlot: {
    position: 'absolute',
    top: NAME_TOP,
    left: 0,
    right: NAME_INSET,
    alignItems: 'flex-start',
  },
  name: {
    fontSize: 22,
    lineHeight: NAME_LINE_HEIGHT,
    fontFamily: Fonts.bold,
  },
  headerActions: {
    position: 'absolute',
    top: 0,
    right: 0,
    flexDirection: 'row',
    gap: Spacing.three - 4,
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
  // Pinned to the bottom when the card is dragged taller.
  actions: {
    gap: Spacing.three - 4,
    marginTop: 'auto',
    paddingTop: Spacing.one,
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
