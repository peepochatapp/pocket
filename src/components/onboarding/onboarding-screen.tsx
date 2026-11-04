import { File } from 'expo-file-system'
import { Image } from 'expo-image'
import { useCallback, useEffect, useRef, useState } from 'react'
import { BackHandler, StyleSheet, Text, View } from 'react-native'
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
import { WelcomeHero } from '@/components/onboarding/welcome-hero'
import { Fonts, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useNotificationAccess } from '@/hooks/chat/use-notification-access'
import { useTwitchSignIn } from '@/hooks/twitch/use-twitch-sign-in'
import { useTheme } from '@/hooks/use-theme'
import { parseBackup, type ParsedBackup } from '@/lib/peepochat/backup'
import type { TwitchChannel } from '@/lib/peepochat/config'

/**
 * First-run setup, mirroring Peepochat's onboarding: sign in (or restore a
 * backup and then sign in), allow notifications, and pick channels.
 *
 * Steps before sign-in are local state. After it, the step follows from what's
 * still missing, so Android killing Pocket while Twitch is open in the browser
 * lands back in the right place.
 */

type Step = 'welcome' | 'review' | 'restore-sign-in' | 'notifications' | 'channels'
type SignedOutStep = Extract<Step, 'welcome' | 'review' | 'restore-sign-in'>
type Flow = 'fresh' | 'restore'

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

  // Restored channels with no sign-in means a restore was interrupted.
  const [flow, setFlow] = useState<Flow>(() => (!setupComplete && channels.length > 0 ? 'restore' : 'fresh'))
  const [signedOutStep, setSignedOutStep] = useState<SignedOutStep>(() =>
    flow === 'restore' ? 'restore-sign-in' : 'welcome'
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

  // Remembered so the progress bar keeps its length once notifications are allowed.
  if (step === 'notifications' && !notificationsShown) setNotificationsShown(true)

  useEffect(() => {
    if (step === 'done' && !setupComplete) completeSetup()
  }, [completeSetup, setupComplete, step])

  // Direction for the slide: forward from the right, back from the left.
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

  // ---------- actions ----------

  const pickBackup = async () => {
    if (picking) return
    setPicking(true)
    setPickError(null)
    try {
      const picked = await File.pickFileAsync({ mimeTypes: ['application/json', 'text/plain', '*/*'] })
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

  // Undo the restore: nothing else is set up yet, so start from a clean slate.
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
      // Blocked stays on this step to open system settings; turning them on there should still notify.
      if (result !== 'blocked') {
        updateSettings('highlights', { systemNotificationsEnabled: result === 'allowed' })
        setNotificationsAnswered(true)
      }
    } finally {
      setRequesting(false)
    }
  }

  const skipNotifications = () => {
    // Don't let the background service ask again right after.
    updateSettings('highlights', { systemNotificationsEnabled: false })
    setNotificationsAnswered(true)
  }

  const finishChannels = (picked: TwitchChannel[]) => {
    for (const channel of picked) addChannel(channel)
    if (picked[0]) setActiveChannel(picked[0].login)
  }

  // Signed in, the way back is signing out again.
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

  // ---------- render ----------

  // Signing back in after a sign-out goes straight to chat.
  if (setupComplete && signedIn) return <View style={[styles.root, { backgroundColor: colors.chatBackground }]} />

  const signInBusy = twitch.status !== 'idle'
  const signInStatus = twitch.status === 'finishing' ? 'Signing you in…' : null

  return (
    <View style={[styles.root, { backgroundColor: colors.chatBackground }]}>
      {step === 'welcome' ? (
        <WelcomeStep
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
      )}
    </View>
  )
}

function WelcomeStep({
  returning,
  busy,
  status,
  error,
  picking,
  onSignIn,
  onRestore,
}: {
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
  return (
    <Animated.View entering={FadeIn.duration(200)} style={styles.root}>
      <View style={styles.hero}>
        <WelcomeHero topInset={insets.top} />
      </View>
      <Animated.View entering={FadeInDown.duration(420).delay(120)} style={styles.intro}>
        <Image source={require('@/../assets/images/icon.png')} style={styles.logo} contentFit="cover" />
        <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
          {returning ? 'Welcome back' : 'Welcome to Peepochat'}
        </Text>
        <Text style={[styles.description, { color: colors.textSecondary }]}>
          {returning
            ? 'Your channels and settings are still on this phone. Sign in to pick up where you left off.'
            : 'Keep all your Twitch chats in one sidebar, with 7TV, BTTV, and FFZ emotes built in.'}
        </Text>
      </Animated.View>
      <ActionTray>
        <PrimaryButton label="Sign in with Twitch" onPress={onSignIn} busy={busy} disabled={picking} />
        <SecondaryButton label="Restore a backup" icon="restore" onPress={onRestore} busy={picking} disabled={busy} />
        {error ? <TrayNote error>{error}</TrayNote> : status ? <TrayNote>{status}</TrayNote> : null}
      </ActionTray>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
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
  // The app icon, resting over the bottom of the hero.
  logo: {
    width: 104,
    height: 104,
    marginTop: -64,
    marginBottom: Spacing.two,
    borderRadius: 30,
    boxShadow: '0 12px 32px rgba(0, 0, 0, 0.28)',
  },
  title: {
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
