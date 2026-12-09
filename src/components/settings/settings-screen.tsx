import { useCallback, useEffect, useState, type ComponentType } from 'react'
import {
  Alert,
  BackHandler,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native'
import Animated, { Easing, FadeIn, SlideInRight, SlideOutRight } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { ChannelAvatar } from '@/components/chrome/channel-avatar'
import { SIDEBAR_RAIL_WIDTH, TOP_BAR_HEIGHT } from '@/components/chrome/constants'
import { AboutPage } from '@/components/settings/pages/about-page'
import { AppearancePage } from '@/components/settings/pages/appearance-page'
import { ChatPage } from '@/components/settings/pages/chat-page'
import { DataPage } from '@/components/settings/pages/data-page'
import { NicknamesPage } from '@/components/settings/pages/nicknames-page'
import { NotificationsPage } from '@/components/settings/pages/notifications-page'
import { PerformancePage } from '@/components/settings/pages/performance-page'
import { PingsPage } from '@/components/settings/pages/pings-page'
import { PlayerPage } from '@/components/settings/pages/player-page'
import { ServicesPage } from '@/components/settings/pages/services-page'
import {
  SettingsNavigationProvider,
  type SettingsPageId,
} from '@/components/settings/settings-navigation'
import {
  PAGE_PADDING,
  SettingsButtonRow,
  SettingsGroup,
  SettingsNavRow,
} from '@/components/settings/settings-primitives'
import { ChromeButton } from '@/components/ui/chrome-button'
import { SnackbarSlot } from '@/components/ui/snackbar'
import { type IconName } from '@/components/ui/icon'
import { CONNECTED_GAP } from '@/components/ui/connected-shape'
import { Fonts, Shape, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useTwitchAuth } from '@/hooks/twitch/use-twitch-auth'
import { isWideLayout, settingsListWidth } from '@/hooks/use-adaptive-layout'
import { useTheme } from '@/hooks/use-theme'
import { pocketVersion } from '@/lib/peepochat/backup'

type PageId = SettingsPageId

const PAGES: Record<
  PageId,
  { label: string; title?: string; icon: IconName; component: ComponentType }
> = {
  appearance: { label: 'Appearance', icon: 'palette', component: AppearancePage },
  chat: { label: 'Chat', icon: 'chat', component: ChatPage },
  player: { label: 'Player', icon: 'watch', component: PlayerPage },
  services: { label: 'Services', icon: 'plug', component: ServicesPage },
  notifications: { label: 'Notifications', icon: 'bell', component: NotificationsPage },
  pings: { label: 'Pings', icon: 'bellBadge', component: PingsPage },
  nicknames: { label: 'Nicknames', icon: 'pencil', component: NicknamesPage },
  performance: { label: 'Performance & Battery', icon: 'battery', component: PerformancePage },
  data: { label: 'Data Management', icon: 'database', component: DataPage },
  about: { label: 'About Peepochat Pocket', title: 'About', icon: 'info', component: AboutPage },
}

const DEFAULT_PAGE: PageId = 'appearance'

const GROUPS: PageId[][] = [
  ['appearance', 'chat', 'player', 'services'],
  ['notifications', 'pings', 'nicknames'],
  ['performance'],
  ['data', 'about'],
]

const OPEN = SlideInRight.duration(260).easing(Easing.out(Easing.cubic))
const CLOSE = SlideOutRight.duration(200).easing(Easing.in(Easing.cubic))
const PUSH = SlideInRight.duration(240).easing(Easing.out(Easing.cubic))
const POP = SlideOutRight.duration(200).easing(Easing.in(Easing.cubic))
const SWAP = FadeIn.duration(160)

const AVATAR_SIZE = 96

function ProfileCard() {
  const colors = useTheme()
  const { account } = usePeepochat()
  const { signOut } = useTwitchAuth()
  if (!account) return null

  const confirmSignOut = () =>
    Alert.alert('Log out?', 'Your channels and settings stay saved on this device.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Log out', style: 'destructive', onPress: () => void signOut() },
    ])

  return (
    <View style={styles.profile}>
      <View style={[styles.profileCard, { backgroundColor: colors.backgroundElement }]}>
        <View style={styles.profileName}>
          <Text style={[styles.displayName, { color: colors.text }]} numberOfLines={1}>
            {account.displayName || account.login}
          </Text>
          {account.displayName && account.displayName.toLowerCase() !== account.login ? (
            <Text style={[styles.login, { color: colors.textSecondary }]} numberOfLines={1}>
              @{account.login}
            </Text>
          ) : null}
        </View>
        <View style={[styles.profileDivider, { backgroundColor: colors.chatBackground }]} />
        <SettingsButtonRow
          icon="logout"
          label="Log out of this account"
          destructive
          onPress={confirmSignOut}
        />
      </View>
      <View style={styles.avatar} pointerEvents="none">
        <ChannelAvatar login={account.login} uri={account.profileImageUrl} size={AVATAR_SIZE} />
      </View>
    </View>
  )
}

function RootList({ selected, onOpen }: { selected?: PageId; onOpen: (page: PageId) => void }) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <ScrollView
      contentContainerStyle={[
        styles.root,
        selected && styles.rootList,
        { paddingBottom: Spacing.four + insets.bottom },
      ]}
    >
      <ProfileCard />
      {GROUPS.map((group) => (
        <SettingsGroup key={group[0]}>
          {group.map((id) => (
            <SettingsNavRow
              key={id}
              icon={PAGES[id].icon}
              label={PAGES[id].label}
              selected={selected === undefined ? undefined : selected === id}
              onPress={() => onOpen(id)}
            />
          ))}
        </SettingsGroup>
      ))}
      <View style={styles.footer}>
        <Text style={[styles.footerText, { color: colors.textSecondary }]}>
          Peepochat Pocket v{pocketVersion()}
        </Text>
        <Text style={[styles.footerText, { color: colors.textSecondary }]}>
          An rcw.lol Project — © {new Date().getFullYear()} All Rights Reserved.
        </Text>
      </View>
    </ScrollView>
  )
}

export function SettingsScreen({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const wide = isWideLayout(width)
  const [stack, setStack] = useState<PageId[]>([])
  const [wasVisible, setWasVisible] = useState(visible)
  const page = stack.at(-1) ?? (wide ? DEFAULT_PAGE : null)
  const nested = stack.length > (wide ? 1 : 0)
  const openRoot = useCallback((next: PageId) => setStack([next]), [])
  const push = useCallback((next: PageId) => setStack((current) => [...current, next]), [])
  const back = useCallback(() => setStack((current) => current.slice(0, -1)), [])

  if (visible !== wasVisible) {
    setWasVisible(visible)
    if (visible) setStack([])
  }

  useEffect(() => {
    if (!visible) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (nested) back()
      else onClose()
      return true
    })
    return () => subscription.remove()
  }, [back, nested, onClose, visible])

  if (!visible) return null

  const current = page ? PAGES[page] : null
  const Page = current?.component
  const listWidth = settingsListWidth(width)

  return (
    <Animated.View
      entering={OPEN}
      exiting={CLOSE}
      style={[styles.overlay, { backgroundColor: colors.chatBackground }]}
    >
      <View
        style={[
          styles.header,
          {
            backgroundColor: colors.sidebar,
            borderBottomColor: colors.divider,
            paddingTop: insets.top,
          },
        ]}
      >
        <View style={styles.headerRow}>
          {wide ? (
            <View
              style={[styles.listHeader, { width: listWidth, borderRightColor: colors.divider }]}
            >
              <Text
                style={[styles.listTitle, { color: colors.text }]}
                numberOfLines={1}
                accessibilityRole="header"
              >
                Settings
              </Text>
            </View>
          ) : null}
          {current && nested ? (
            <View style={styles.slot}>
              <ChromeButton
                icon="back"
                label={stack.length > 1 ? 'Back' : 'Back to settings'}
                onPress={back}
              />
            </View>
          ) : (
            <View style={styles.titleInset} />
          )}
          <Text
            style={[styles.title, { color: colors.text }]}
            numberOfLines={1}
            accessibilityRole="header"
          >
            {current ? (current.title ?? current.label) : 'Settings'}
          </Text>
          <View style={styles.slot}>
            <ChromeButton icon="close" label="Close settings" onPress={onClose} />
          </View>
        </View>
      </View>

      {wide ? (
        <View style={styles.split}>
          <View style={[styles.listPane, { width: listWidth, borderRightColor: colors.divider }]}>
            <RootList selected={page ?? DEFAULT_PAGE} onOpen={openRoot} />
          </View>
          <View style={styles.body}>
            {Page ? (
              <Animated.View
                key={page}
                entering={nested ? PUSH : SWAP}
                style={[StyleSheet.absoluteFill, { backgroundColor: colors.chatBackground }]}
              >
                <SettingsNavigationProvider value={openRoot}>
                  <Page />
                </SettingsNavigationProvider>
              </Animated.View>
            ) : null}
            <SnackbarSlot bottom={Math.max(insets.bottom, Spacing.two) + Spacing.three} />
          </View>
        </View>
      ) : (
        <View style={styles.body}>
          <RootList onOpen={openRoot} />
          {Page ? (
            <Animated.View
              key={page}
              entering={PUSH}
              exiting={POP}
              style={[StyleSheet.absoluteFill, { backgroundColor: colors.chatBackground }]}
            >
              <SettingsNavigationProvider value={push}>
                <Page />
              </SettingsNavigationProvider>
            </Animated.View>
          ) : null}
          <SnackbarSlot bottom={Math.max(insets.bottom, Spacing.two) + Spacing.three} />
        </View>
      )}
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 10,
    elevation: 10,
  },
  header: {
    borderBottomWidth: 1,
  },
  headerRow: {
    height: TOP_BAR_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
  },
  slot: {
    width: SIDEBAR_RAIL_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleInset: {
    width: Spacing.four,
  },
  title: {
    flex: 1,
    fontSize: 20,
    fontFamily: Fonts.bold,
  },
  listTitle: {
    fontSize: 20,
    fontFamily: Fonts.bold,
  },
  body: {
    flex: 1,
  },
  split: {
    flex: 1,
    flexDirection: 'row',
  },
  listHeader: {
    alignSelf: 'stretch',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    borderRightWidth: 1,
  },
  listPane: {
    borderRightWidth: 1,
  },
  root: {
    padding: PAGE_PADDING,
    paddingTop: Spacing.four + Spacing.one,
    gap: Spacing.three + 4,
  },
  rootList: {
    paddingTop: Spacing.three,
  },
  profile: {
    paddingTop: AVATAR_SIZE / 2,
  },
  profileCard: {
    borderRadius: Shape.extraLarge,
    overflow: 'hidden',
    paddingTop: AVATAR_SIZE / 2 + Spacing.two,
  },
  avatar: {
    position: 'absolute',
    top: 0,
    alignSelf: 'center',
  },
  profileName: {
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.three,
    gap: 2,
  },
  displayName: {
    fontSize: 22,
    fontFamily: Fonts.bold,
  },
  login: {
    fontSize: 14,
    fontFamily: Fonts.regular,
  },
  profileDivider: {
    height: CONNECTED_GAP,
  },
  footer: {
    alignItems: 'center',
    gap: 2,
    paddingTop: Spacing.one,
    opacity: 0.5,
  },
  footerText: {
    fontSize: 13,
    fontFamily: Fonts.regular,
    textAlign: 'center',
  },
})
