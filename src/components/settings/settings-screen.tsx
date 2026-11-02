import { useCallback, useEffect, useState, type ComponentType } from 'react'
import { Alert, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import Animated, {
  Easing,
  SlideInDown,
  SlideInRight,
  SlideOutDown,
  SlideOutRight,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { ChannelAvatar } from '@/components/chrome/channel-avatar'
import { SIDEBAR_RAIL_WIDTH, TOP_BAR_BUTTON_SIZE, TOP_BAR_HEIGHT } from '@/components/chrome/constants'
import { AboutPage } from '@/components/settings/pages/about-page'
import { AppearancePage } from '@/components/settings/pages/appearance-page'
import { ChatPage } from '@/components/settings/pages/chat-page'
import { DataPage } from '@/components/settings/pages/data-page'
import { NicknamesPage } from '@/components/settings/pages/nicknames-page'
import { NotificationsPage } from '@/components/settings/pages/notifications-page'
import { PerformancePage } from '@/components/settings/pages/performance-page'
import { PingsPage } from '@/components/settings/pages/pings-page'
import { ServicesPage } from '@/components/settings/pages/services-page'
import { SettingsNavigationProvider, type SettingsPageId } from '@/components/settings/settings-navigation'
import {
  PAGE_PADDING,
  SettingsButtonRow,
  SettingsGroup,
  SettingsNavRow,
} from '@/components/settings/settings-primitives'
import { Icon, type IconName } from '@/components/ui/icon'
import { Fonts, Radius, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useTwitchAuth } from '@/hooks/twitch/use-twitch-auth'
import { useTheme } from '@/hooks/use-theme'
import { pocketVersion } from '@/lib/peepochat/backup'

type PageId = SettingsPageId

const PAGES: Record<PageId, { label: string; title?: string; icon: IconName; component: ComponentType }> = {
  appearance: { label: 'Appearance', icon: 'palette', component: AppearancePage },
  chat: { label: 'Chat', icon: 'chat', component: ChatPage },
  services: { label: 'Services', icon: 'plug', component: ServicesPage },
  notifications: { label: 'Notifications', icon: 'bell', component: NotificationsPage },
  pings: { label: 'Pings', icon: 'bellBadge', component: PingsPage },
  nicknames: { label: 'Nicknames', icon: 'pencil', component: NicknamesPage },
  performance: { label: 'Performance & Battery', icon: 'battery', component: PerformancePage },
  data: { label: 'Data Management', icon: 'database', component: DataPage },
  about: { label: 'About Peepochat Pocket', title: 'About', icon: 'info', component: AboutPage },
}

// Grouped as in the mockup.
const GROUPS: PageId[][] = [
  ['appearance', 'chat', 'services'],
  ['notifications', 'pings', 'nicknames'],
  ['performance'],
  ['data', 'about'],
]

const OPEN = SlideInDown.duration(280).easing(Easing.out(Easing.cubic))
const CLOSE = SlideOutDown.duration(220).easing(Easing.in(Easing.cubic))
const PUSH = SlideInRight.duration(240).easing(Easing.out(Easing.cubic))
const POP = SlideOutRight.duration(200).easing(Easing.in(Easing.cubic))

function HeaderButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const colors = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [
        styles.headerButton,
        {
          backgroundColor: pressed ? colors.backgroundSelected : colors.chromeButton,
          borderColor: colors.chromeButtonBorder,
        },
      ]}>
      <Icon name={icon} size={22} color={colors.text} />
    </Pressable>
  )
}

const AVATAR_SIZE = 96

/** The signed-in account, with log out. The picture sits on the card's top edge. */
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
      <View style={[styles.profileCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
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
        <View style={[styles.profileDivider, { backgroundColor: colors.cardBorder }]} />
        <SettingsButtonRow icon="logout" label="Log out of this account" destructive onPress={confirmSignOut} />
      </View>
      <View style={styles.avatar} pointerEvents="none">
        <ChannelAvatar login={account.login} uri={account.profileImageUrl} size={AVATAR_SIZE} />
      </View>
    </View>
  )
}

function RootList({ onOpen }: { onOpen: (page: PageId) => void }) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <ScrollView contentContainerStyle={[styles.root, { paddingBottom: Spacing.four + insets.bottom }]}>
      <ProfileCard />
      {GROUPS.map((group) => (
        <SettingsGroup key={group[0]}>
          {group.map((id) => (
            <SettingsNavRow key={id} icon={PAGES[id].icon} label={PAGES[id].label} onPress={() => onOpen(id)} />
          ))}
        </SettingsGroup>
      ))}
      <View style={styles.footer}>
        <Text style={[styles.footerText, { color: colors.textSecondary }]}>Peepochat Pocket v{pocketVersion()}</Text>
        <Text style={[styles.footerText, { color: colors.textSecondary }]}>
          An rcw.lol Project — © {new Date().getFullYear()} All Rights Reserved.
        </Text>
      </View>
    </ScrollView>
  )
}

/**
 * Full-screen settings, drawn over the app shell rather than in a Modal so
 * keyboard handling and safe areas behave like the rest of the app.
 */
export function SettingsScreen({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  // Pages opened from other pages stack, so back returns to where you were.
  const [stack, setStack] = useState<PageId[]>([])
  const [wasVisible, setWasVisible] = useState(visible)
  const page = stack.at(-1) ?? null
  const openRoot = useCallback((next: PageId) => setStack([next]), [])
  const push = useCallback((next: PageId) => setStack((current) => [...current, next]), [])
  const back = useCallback(() => setStack((current) => current.slice(0, -1)), [])

  // Always open on the main list.
  if (visible !== wasVisible) {
    setWasVisible(visible)
    if (visible) setStack([])
  }

  useEffect(() => {
    if (!visible) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (page) back()
      else onClose()
      return true
    })
    return () => subscription.remove()
  }, [back, onClose, page, visible])

  if (!visible) return null

  const current = page ? PAGES[page] : null
  const Page = current?.component

  return (
    <Animated.View entering={OPEN} exiting={CLOSE} style={[styles.overlay, { backgroundColor: colors.chatBackground }]}>
      <View
        style={[
          styles.header,
          { backgroundColor: colors.sidebar, borderBottomColor: colors.divider, paddingTop: insets.top },
        ]}>
        <View style={styles.headerRow}>
          {current ? (
            <View style={styles.slot}>
              <HeaderButton icon="back" label={stack.length > 1 ? 'Back' : 'Back to settings'} onPress={back} />
            </View>
          ) : (
            <View style={styles.titleInset} />
          )}
          <Text style={[styles.title, { color: colors.text }]} numberOfLines={1} accessibilityRole="header">
            {current ? (current.title ?? current.label) : 'Settings'}
          </Text>
          <View style={styles.slot}>
            <HeaderButton icon="close" label="Close settings" onPress={onClose} />
          </View>
        </View>
      </View>

      <View style={styles.body}>
        <RootList onOpen={openRoot} />
        {Page ? (
          <Animated.View
            key={page}
            entering={PUSH}
            exiting={POP}
            style={[StyleSheet.absoluteFill, { backgroundColor: colors.chatBackground }]}>
            <SettingsNavigationProvider value={push}>
              <Page />
            </SettingsNavigationProvider>
          </Animated.View>
        ) : null}
      </View>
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
  headerButton: {
    width: TOP_BAR_BUTTON_SIZE,
    height: TOP_BAR_BUTTON_SIZE,
    borderRadius: TOP_BAR_BUTTON_SIZE / 2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
  },
  root: {
    padding: PAGE_PADDING,
    paddingTop: Spacing.four + Spacing.one,
    gap: Spacing.three + 4,
  },
  profile: {
    paddingTop: AVATAR_SIZE / 2,
  },
  profileCard: {
    borderRadius: Radius.lg,
    borderWidth: 1,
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
    height: StyleSheet.hairlineWidth,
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
