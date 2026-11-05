import * as Clipboard from 'expo-clipboard'
import * as Haptics from 'expo-haptics'
import { Image } from 'expo-image'
import * as WebBrowser from 'expo-web-browser'
import { useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import {
  Alert,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native'
import Animated, { Extrapolation, interpolate, useAnimatedStyle, useSharedValue } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import {
  CARD_PADDING,
  CardButton,
  CircleButton,
  InfoTile,
  StatusNote,
} from '@/components/cards/card-parts'
import { Sheet, SheetScrollable, useSheetExpansion } from '@/components/ui/sheet'
import { type IconName } from '@/components/ui/icon'
import {
  POPOVER_MENU_WIDTH,
  PopoverMenu,
  PopoverMenuDivider,
  PopoverMenuRow,
  type MenuAnchor,
} from '@/components/ui/popover-menu'
import { SheetMenu } from '@/components/ui/sheet-menu'
import { Fonts, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useChatRole } from '@/hooks/chat/use-chat'
import { useUserCard, type UserCardData } from '@/hooks/chat/use-user-card'
import { useTheme } from '@/hooks/use-theme'
import { chatStore } from '@/lib/chat/chat-store'
import {
  chatlogsUserUrl,
  moderationAccess,
  TIMEOUT_PRESETS,
  twitchChannelUrl,
} from '@/lib/chat/moderation'
import type { UserCardTarget } from '@/lib/chat/user-card'
import { requestUserSearch } from '@/lib/search/user-search'
import { blockedUsers, canManageBlockedUsers } from '@/lib/twitch/blocked-users'
import {
  banTwitchUser,
  setTwitchModerator,
  setTwitchVip,
  TwitchApiError,
  unbanTwitchUser,
} from '@/lib/twitch/twitch-api'
import { showSnackbar } from '@/lib/ui/snackbar'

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
  const selfRole = useChatRole(channelLogin)
  const [shown, setShown] = useState(target)
  const [timeoutOpen, setTimeoutOpen] = useState(false)
  const [pending, setPending] = useState<string | null>(null)
  const [menuAnchor, setMenuAnchor] = useState<MenuAnchor | null>(null)
  const blockList = useSyncExternalStore(blockedUsers.subscribe, blockedUsers.getSnapshot)

  // Keep the last user on screen while the sheet animates out.
  if (target && target !== shown) {
    setShown(target)
    setTimeoutOpen(false)
    setMenuAnchor(null)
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
    self: selfRole,
    target: { userId, login, isModerator },
  })
  const createdAt = profile ? formatDate(profile.createdAt) : null

  const isSelf = Boolean(account && userId === account.id)
  const isBlocked = Boolean(userId && blockList.ids.has(userId)) || blockList.logins.has(login.toLowerCase())

  /** `inChannel`: the action needs the channel's id, which arrives with its first message. */
  const run = async (
    key: string,
    icon: IconName,
    action: () => Promise<void>,
    success: string,
    inChannel = true
  ) => {
    if (pending) return
    const broadcasterId = chatStore.getRoomId(channelLogin)
    if (!account || !userId || (inChannel && !broadcasterId)) {
      showSnackbar({ message: 'Still loading this user. Try again in a moment.', icon: 'info' })
      return
    }
    setPending(key)
    try {
      await action()
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      showSnackbar({ message: success, icon })
      card.reload()
    } catch (error) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      showSnackbar({ message: errorText(error, 'That didn’t work. Try again.'), icon })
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
    setTimeoutOpen(false)
    void run(
      'timeout',
      'timer',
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
        onPress: () => void run('ban', 'ban', () => banTwitchUser(auth()), `${displayName} was banned.`),
      },
    ])

  const pardon = () =>
    void run(
      'pardon',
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
    showSnackbar({ message: `Copied ${what}`, icon: 'copy' })
  }

  const setBlocked = (blocked: boolean) =>
    void run(
      blocked ? 'block' : 'unblock',
      blocked ? 'blockUser' : 'unblockUser',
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

  const closeMenu = () => setMenuAnchor(null)
  /** Closes the menu, then runs the item's action. */
  const item = (key: string, label: string, icon: IconName, action: () => void, destructive = false): MenuItem => ({
    key,
    label,
    icon,
    destructive,
    onPress: () => {
      closeMenu()
      action()
    },
  })

  const menuGroups: MenuItem[][] = [
    onMention
      ? [
          item('mention', `Mention @${displayName}`, 'mention', () => {
            onClose()
            onMention(displayName)
          }),
        ]
      : [],
    [
      item('twitch', 'Open channel on Twitch', 'open', () => openUrl(twitchChannelUrl(login))),
      item('logs', 'View chatlogs', 'logs', () => openUrl(chatlogsUserUrl(channelLogin, login), true)),
    ],
    [
      item('copy-name', 'Copy username', 'copy', () => copy(login, 'username')),
      ...(userId ? [item('copy-id', 'Copy user ID', 'id', () => copy(userId, 'user ID'))] : []),
    ],
    [
      ...(!isSelf && userId && canManageBlockedUsers(account)
        ? [
            item(
              'block',
              isBlocked ? 'Unblock user' : 'Block user',
              isBlocked ? 'unblockUser' : 'blockUser',
              () => (isBlocked ? setBlocked(false) : confirmBlock()),
              !isBlocked
            ),
          ]
        : []),
      ...(access.canManageMods
        ? [
            item(
              'mod',
              isModerator ? 'Remove moderator' : 'Make moderator',
              isModerator ? 'removeMod' : 'addMod',
              () =>
                void run(
                  'mod',
                  isModerator ? 'removeMod' : 'addMod',
                  () => setTwitchModerator({ ...auth(), moderator: !isModerator }),
                  isModerator ? `${displayName} is no longer a moderator.` : `${displayName} is now a moderator.`
                ),
              isModerator
            ),
          ]
        : []),
      ...(access.canManageVips
        ? [
            item(
              'vip',
              isVip ? 'Remove VIP' : 'Make VIP',
              'vip',
              () =>
                void run(
                  'vip',
                  'vip',
                  () => setTwitchVip({ ...auth(), vip: !isVip }),
                  isVip ? `${displayName} is no longer a VIP.` : `${displayName} is now a VIP.`
                ),
              isVip
            ),
          ]
        : []),
    ],
  ]

  const searchMessages = () => {
    onClose()
    requestUserSearch(channelLogin, login)
  }

  const banner = <UserCardBanner url={card.bannerUrl} />

  // Moderation sits in the footer tray, apart from the profile info.
  const hasTray = access.canBan || access.needsReauth
  const tray =
    hasTray ? (
      <>
        {access.canBan ? (
          <>
            <CardButton
              label="Timeout user"
              icon="timer"
              trailing="chevronRight"
              pending={pending === 'timeout'}
              onPress={() => setTimeoutOpen(true)}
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
          </>
        ) : (
          <StatusNote
            status={{
              tone: 'info',
              text: 'Sign out and back in to use moderation tools. Pocket needs a few new Twitch permissions.',
            }}
          />
        )}
      </>
    ) : null

  return (
    <Sheet
      visible={target !== null}
      onClose={onClose}
      maxHeight="90%"
      expandable
      background={banner}
      footer={tray}>
      <SheetScrollable>
        <ScrollView style={styles.mainScroll} contentContainerStyle={styles.main} bounces={false}>
          <UserCardHeader
            displayName={displayName}
            avatarUrl={profile?.profileImageUrl}
            onSearch={searchMessages}
            onMore={setMenuAnchor}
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
        </ScrollView>
      </SheetScrollable>

      {/* Its own sheet, stacked over the card; inside it for the same reason as the menu. */}
      <Sheet visible={timeoutOpen} onClose={() => setTimeoutOpen(false)}>
        <View style={styles.timeoutHeader}>
          <Text style={[styles.timeoutTitle, { color: colors.text }]} numberOfLines={1}>
            Timeout {displayName}
          </Text>
          <Text style={[styles.timeoutSubtitle, { color: colors.textSecondary }]}>
            They can&apos;t chat in #{channelLogin} until it ends.
          </Text>
        </View>
        <SheetMenu
          items={TIMEOUT_PRESETS.map((preset) => ({
            key: preset.short,
            label: preset.label,
            icon: 'timer',
            onPress: () => timeout(preset.seconds, preset.label),
          }))}
        />
      </Sheet>

      {/* Rendered inside the sheet so it stacks on top of it (iOS can't show sibling modals). */}
      {menuAnchor ? <UserCardMenu anchor={menuAnchor} groups={menuGroups} onClose={closeMenu} /> : null}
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
  onMore: (anchor: MenuAnchor) => void
}) {
  const colors = useTheme()
  const progress = useSheetExpansion()
  const moreRef = useRef<View>(null)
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
        <CircleButton icon="search" label="Search messages from this user" onPress={onSearch} />
        <View ref={moreRef} collapsable={false}>
          <CircleButton
            icon="more"
            label="More options"
            onPress={() =>
              moreRef.current?.measureInWindow((x, y, width, height) => onMore({ x, y, width, height }))
            }
          />
        </View>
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

type MenuItem = {
  key: string
  label: string
  icon: IconName
  destructive: boolean
  onPress: () => void
}

const MENU_GAP = 6
const MENU_EDGE = Spacing.two

/** The card's extra actions, in a popover under the ellipsis button. */
function UserCardMenu({
  anchor,
  groups,
  onClose,
}: {
  anchor: MenuAnchor
  groups: MenuItem[][]
  onClose: () => void
}) {
  const insets = useSafeAreaInsets()
  const window = useWindowDimensions()
  const [menuHeight, setMenuHeight] = useState(0)

  // Right-aligned under the button; flipped above it when there's no room below.
  const below = anchor.y + anchor.height + MENU_GAP
  const above = anchor.y - MENU_GAP - menuHeight
  const fitsBelow = below + menuHeight <= window.height - insets.bottom - MENU_EDGE
  const top = fitsBelow ? below : Math.max(insets.top + MENU_EDGE, above)
  const left = Math.max(
    MENU_EDGE,
    Math.min(window.width - MENU_EDGE - POPOVER_MENU_WIDTH, anchor.x + anchor.width - POPOVER_MENU_WIDTH)
  )

  const handleLayout = (event: LayoutChangeEvent) => setMenuHeight(event.nativeEvent.layout.height)
  const visibleGroups = groups.filter((group) => group.length > 0)

  return (
    <PopoverMenu position={{ top, left }} measured={menuHeight > 0} onLayout={handleLayout} onClose={onClose}>
      {visibleGroups.map((group, index) => (
        <View key={group[0]!.key}>
          {index > 0 ? <PopoverMenuDivider /> : null}
          {group.map((entry) => (
            <PopoverMenuRow
              key={entry.key}
              icon={entry.icon}
              label={entry.label}
              destructive={entry.destructive}
              onPress={entry.onPress}
            />
          ))}
        </View>
      ))}
    </PopoverMenu>
  )
}

const styles = StyleSheet.create({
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
  // Tall enough to hide the rest of the banner below the fade. It tucks up
  // under the fade's solid end so the two layers can't round apart into a
  // thin unfaded line.
  bannerCover: {
    height: EXPANDED_BANNER_HEIGHT,
    marginTop: -2,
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
  timeoutHeader: {
    paddingHorizontal: Spacing.four - 4,
    paddingBottom: Spacing.three - 4,
    gap: 2,
  },
  timeoutTitle: {
    fontSize: 17,
    fontFamily: Fonts.bold,
  },
  timeoutSubtitle: {
    fontSize: 13,
    fontFamily: Fonts.regular,
  },
  errorBlock: {
    gap: Spacing.three - 4,
  },
})
