import { File } from 'expo-file-system'
import { Image } from 'expo-image'
import { useCallback, useEffect, useRef, useState } from 'react'
import { BackHandler, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { BackgroundConnection } from '../../../modules/background-connection'
import { BackupReviewStep, RestoreSignInStep } from '@/components/onboarding/backup-steps'
import { ChannelsStep } from '@/components/onboarding/channels-step'
import { NotificationsStep } from '@/components/onboarding/notifications-step'
import {
  ActionTray,
  OnboardingHeader,
  PrimaryButton,
  SecondaryButton,
  TrayNote,
  type StepDirection,
} from '@/components/onboarding/onboarding-parts'
import { WelcomeHero, WelcomeShowcase } from '@/components/onboarding/welcome-hero'
import { Fonts, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useNotificationAccess } from '@/hooks/chat/use-notification-access'
import { useTwitchSignIn } from '@/hooks/twitch/use-twitch-sign-in'
import { isWideLayout } from '@/hooks/use-adaptive-layout'
import { useBottomInset } from '@/hooks/use-bottom-inset'
import { useTheme } from '@/hooks/use-theme'
import { parseBackup, type ParsedBackup } from '@/lib/peepochat/backup'
import type { TwitchChannel } from '@/lib/peepochat/config'

type Step = 'welcome' | 'review' | 'restore-sign-in' | 'notifications' | 'channels'
type SignedOutStep = Extract<Step, 'welcome' | 'review' | 'restore-sign-in'>
type Flow = 'fresh' | 'restore'
type Layout = 'compact' | 'stacked' | 'split'

const SPLIT_MIN_WIDTH = 720
const SHOWCASE_MIN_ASPECT = 1.3
const PANEL_MIN_WIDTH = 360
const PANEL_MAX_WIDTH = 480
const PANEL_FRACTION = 0.4
const SHOWCASE_GUTTER = Spacing.five + Spacing.two

function onboardingLayout(width: number, height: number): Layout {
  if (width >= SPLIT_MIN_WIDTH && width >= height * SHOWCASE_MIN_ASPECT) return 'split'
  if (isWideLayout(width) && height >= width * SHOWCASE_MIN_ASPECT) return 'stacked'
  return 'compact'
}

function panelWidth(width: number) {
  return Math.round(Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, width * PANEL_FRACTION)))
}

const ORDER: Record<Step, number> = {
  welcome: 0,
  review: 1,
  'restore-sign-in': 2,
  notifications: 3,
  channels: 4,
}

function isCancel(error: unknown) {
  return error instanceof Error && /cancel/i.test(error.message)
}

export function OnboardingScreen() {
  const colors = useTheme()
  const window = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const layout = onboardingLayout(window.width, window.height)
  const {
    account,
    channels,
    setupComplete,
    completeSetup,
    setAccount,
    addChannel,
    setActiveChannel,
    restoreBackup,
    deleteAllData,
    updateSettings,
  } = usePeepochat()
  const twitch = useTwitchSignIn()
  const [access, requestAccess] = useNotificationAccess()

  const [flow, setFlow] = useState<Flow>(() =>
    !setupComplete && channels.length > 0 ? 'restore' : 'fresh',
  )
  const [signedOutStep, setSignedOutStep] = useState<SignedOutStep>(() =>
    flow === 'restore' ? 'restore-sign-in' : 'welcome',
  )
  const [pendingBackup, setPendingBackup] = useState<ParsedBackup | null>(null)
  const [pickError, setPickError] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [notificationsAnswered, setNotificationsAnswered] = useState(false)
  const [notificationsShown, setNotificationsShown] = useState(false)
  const [requesting, setRequesting] = useState(false)

  const signedIn = Boolean(account?.accessToken)

  let step: Step | 'waiting' | 'done'
  if (!signedIn) step = signedOutStep
  else if (access === null) step = 'waiting'
  else if (!notificationsAnswered && access !== 'allowed') step = 'notifications'
  else if (channels.length === 0) step = 'channels'
  else step = 'done'

  if (step === 'notifications' && !notificationsShown) setNotificationsShown(true)

  useEffect(() => {
    if (step === 'done' && !setupComplete) completeSetup()
  }, [completeSetup, setupComplete, step])

  const [transition, setTransition] = useState<{ step: Step; direction: StepDirection }>({
    step: 'welcome',
    direction: 1,
  })
  if (step !== 'waiting' && step !== 'done' && step !== transition.step) {
    setTransition({ step, direction: ORDER[step] >= ORDER[transition.step] ? 1 : -1 })
  }
  const direction = transition.direction

  const sequence: Step[] = [
    'welcome',
    ...(flow === 'restore' ? (['review', 'restore-sign-in'] as const) : []),
    ...(notificationsShown || access !== 'allowed' ? (['notifications'] as const) : []),
    'channels',
  ]

  const pickBackup = async () => {
    if (picking) return
    setPicking(true)
    setPickError(null)
    try {
      const picked = await File.pickFileAsync({
        mimeTypes: ['application/json', 'text/plain', '*/*'],
      })
      if (picked.canceled) return
      const backup = parseBackup(await picked.result.text())
      setPendingBackup(backup)
      setFlow('restore')
      setSignedOutStep('review')
    } catch (error) {
      if (!isCancel(error)) {
        setPickError(error instanceof Error ? error.message : "Peepochat couldn't read that file.")
      }
    } finally {
      setPicking(false)
    }
  }

  const confirmRestore = () => {
    if (!pendingBackup) return
    restoreBackup(pendingBackup)
    setPendingBackup(null)
    setSignedOutStep('restore-sign-in')
    void twitch.signIn()
  }

  const leaveReview = () => {
    setPendingBackup(null)
    setPickError(null)
    setFlow('fresh')
    setSignedOutStep('welcome')
  }

  const cancelRestore = useCallback(async () => {
    await deleteAllData()
    setFlow('fresh')
    setSignedOutStep('welcome')
  }, [deleteAllData])

  const enableNotifications = async () => {
    if (requesting) return
    setRequesting(true)
    try {
      const result = await requestAccess()
      if (result !== 'blocked') {
        updateSettings('highlights', { systemNotificationsEnabled: result === 'allowed' })
        setNotificationsAnswered(true)
      }
    } finally {
      setRequesting(false)
    }
  }

  const skipNotifications = () => {
    updateSettings('highlights', { systemNotificationsEnabled: false })
    setNotificationsAnswered(true)
  }

  const finishChannels = (picked: TwitchChannel[]) => {
    for (const channel of picked) addChannel(channel)
    if (picked[0]) setActiveChannel(picked[0].login)
  }

  const signOut = useCallback(() => {
    setNotificationsAnswered(false)
    void setAccount(null)
  }, [setAccount])

  const onBack: (() => void) | null =
    step === 'review'
      ? leaveReview
      : step === 'restore-sign-in'
        ? () => void cancelRestore()
        : step === 'notifications'
          ? signOut
          : step === 'channels'
            ? notificationsShown && access !== 'allowed'
              ? () => setNotificationsAnswered(false)
              : signOut
            : null

  const backRef = useRef(onBack)
  useEffect(() => {
    backRef.current = onBack
  })
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!backRef.current) return false
      backRef.current()
      return true
    })
    return () => subscription.remove()
  }, [])

  if (setupComplete && signedIn)
    return <View style={[styles.root, { backgroundColor: colors.chatBackground }]} />

  const signInBusy = twitch.status !== 'idle'
  const signInStatus = twitch.status === 'finishing' ? 'Signing you in…' : null

  const content =
    step === 'welcome' ? (
      <WelcomeStep
        layout={layout}
        returning={setupComplete}
        busy={signInBusy}
        status={signInStatus}
        error={twitch.error ?? pickError}
        picking={picking}
        onSignIn={() => {
          setPickError(null)
          void twitch.signIn()
        }}
        onRestore={() => void pickBackup()}
      />
    ) : step === 'waiting' || step === 'done' ? null : (
      <>
        <OnboardingHeader
          onBack={onBack}
          progress={sequence.indexOf(step) + 1}
          total={sequence.length}
        />
        {step === 'review' && pendingBackup ? (
          <BackupReviewStep
            direction={direction}
            backup={pendingBackup}
            busy={picking}
            error={pickError}
            onRestore={confirmRestore}
            onChooseAnother={() => void pickBackup()}
          />
        ) : step === 'restore-sign-in' ? (
          <RestoreSignInStep
            direction={direction}
            channels={channels}
            busy={signInBusy}
            status={signInStatus}
            error={twitch.error}
            onSignIn={() => void twitch.signIn()}
          />
        ) : step === 'notifications' && account ? (
          <NotificationsStep
            direction={direction}
            access={access}
            login={account.login}
            busy={requesting}
            onEnable={() => void enableNotifications()}
            onOpenSettings={() => BackgroundConnection?.openNotificationSettings()}
            onSkip={skipNotifications}
          />
        ) : step === 'channels' && account ? (
          <ChannelsStep direction={direction} account={account} onFinish={finishChannels} />
        ) : null}
      </>
    )

  if (layout === 'split') {
    return (
      <View style={[styles.root, styles.split, { backgroundColor: colors.background }]}>
        <WelcomeShowcase
          style={{
            paddingTop: insets.top + SHOWCASE_GUTTER,
            paddingBottom: insets.bottom + SHOWCASE_GUTTER,
            paddingLeft: insets.left + SHOWCASE_GUTTER,
            paddingRight: SHOWCASE_GUTTER,
          }}
        />
        <View
          style={[
            styles.panel,
            {
              width: panelWidth(window.width),
              paddingRight: insets.right,
              backgroundColor: colors.chatBackground,
              borderLeftColor: colors.divider,
            },
          ]}
        >
          {content}
        </View>
      </View>
    )
  }

  return <View style={[styles.root, { backgroundColor: colors.chatBackground }]}>{content}</View>
}

function WelcomeStep({
  layout,
  returning,
  busy,
  status,
  error,
  picking,
  onSignIn,
  onRestore,
}: {
  layout: Layout
  returning: boolean
  busy: boolean
  status: string | null
  error: string | null
  picking: boolean
  onSignIn: () => void
  onRestore: () => void
}) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const bottomInset = useBottomInset()
  const split = layout === 'split'

  const intro = (
    <>
      <Image
        source={require('@/../assets/images/icon.png')}
        style={[styles.logo, split ? styles.splitLogo : layout === 'stacked' && styles.stackedLogo]}
        contentFit="cover"
      />
      <Text
        style={[styles.title, split && styles.splitTitle, { color: colors.text }]}
        accessibilityRole="header"
      >
        {returning ? 'Welcome back' : 'Welcome to Peepochat'}
      </Text>
      <Text
        style={[
          styles.description,
          split && styles.splitDescription,
          { color: colors.textSecondary },
        ]}
      >
        {returning
          ? 'Your channels and settings are still on this device. Sign in to pick up where you left off.'
          : 'Keep all your Twitch chats in one sidebar, with 7TV, BTTV, and FFZ emotes built in.'}
      </Text>
    </>
  )

  const actions = (
    <>
      <PrimaryButton
        label="Sign in with Twitch"
        onPress={onSignIn}
        busy={busy}
        disabled={picking}
      />
      <SecondaryButton
        label="Restore a backup"
        icon="restore"
        onPress={onRestore}
        busy={picking}
        disabled={busy}
      />
      {error ? <TrayNote error>{error}</TrayNote> : status ? <TrayNote>{status}</TrayNote> : null}
    </>
  )

  if (split) {
    return (
      <Animated.View entering={FadeIn.duration(200)} style={styles.root}>
        <ScrollView
          style={styles.root}
          contentContainerStyle={[
            styles.splitContent,
            {
              paddingTop: insets.top + Spacing.five,
              paddingBottom: bottomInset + Spacing.five,
            },
          ]}
        >
          <Animated.View entering={FadeInDown.duration(420).delay(120)} style={styles.splitIntro}>
            {intro}
          </Animated.View>
          <Animated.View entering={FadeInDown.duration(420).delay(200)} style={styles.splitActions}>
            {actions}
          </Animated.View>
        </ScrollView>
      </Animated.View>
    )
  }

  return (
    <Animated.View entering={FadeIn.duration(200)} style={styles.root}>
      {layout === 'stacked' ? (
        <WelcomeShowcase
          style={{
            paddingTop: insets.top + SHOWCASE_GUTTER,
            paddingHorizontal: Math.max(insets.left, insets.right) + SHOWCASE_GUTTER,
          }}
        />
      ) : (
        <View style={styles.hero}>
          <WelcomeHero topInset={insets.top} />
        </View>
      )}
      <Animated.View entering={FadeInDown.duration(420).delay(120)} style={styles.intro}>
        {intro}
      </Animated.View>
      <ActionTray>{actions}</ActionTray>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  split: {
    flexDirection: 'row',
  },
  panel: {
    borderLeftWidth: StyleSheet.hairlineWidth,
  },
  splitContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: Spacing.five + Spacing.two,
    gap: Spacing.five,
  },
  splitIntro: {
    gap: Spacing.two,
  },
  splitActions: {
    gap: Spacing.three - 4,
  },
  splitLogo: {
    width: 80,
    height: 80,
    marginTop: 0,
    marginBottom: Spacing.three,
    borderRadius: 24,
  },
  splitTitle: {
    textAlign: 'left',
  },
  splitDescription: {
    textAlign: 'left',
  },
  stackedLogo: {
    marginTop: Spacing.five,
  },
  hero: {
    flex: 1,
    minHeight: 160,
  },
  intro: {
    alignItems: 'center',
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.four,
    gap: Spacing.two,
  },
  logo: {
    width: 104,
    height: 104,
    marginTop: -64,
    marginBottom: Spacing.two,
    borderRadius: 30,
    boxShadow: '0 12px 32px rgba(0, 0, 0, 0.28)',
  },
  title: {
    alignSelf: 'stretch',
    textAlign: 'center',
    fontSize: 34,
    lineHeight: 38,
    fontFamily: Fonts.extraBold,
    letterSpacing: -0.8,
  },
  description: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: Fonts.regular,
    textAlign: 'center',
    maxWidth: 340,
  },
})
