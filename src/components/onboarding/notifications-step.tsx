import { Image } from 'expo-image'
import { StyleSheet, Text, View } from 'react-native'

import {
  PrimaryButton,
  SecondaryButton,
  StepLayout,
  TrayNote,
  type StepDirection,
} from '@/components/onboarding/onboarding-parts'
import { Fonts, Radius, Spacing } from '@/constants/theme'
import type { NotificationAccess } from '@/hooks/chat/use-background-connection'
import { useTheme } from '@/hooks/use-theme'
import { formatLiveNotificationText } from '@/lib/notifications/notification-center'

const APP_ICON = require('@/../assets/images/icon.png')

function NotificationPreview({ title, body, when }: { title: string; body: string; when: string }) {
  const colors = useTheme()
  return (
    <View style={[styles.notification, { backgroundColor: colors.backgroundElement }]}>
      <View style={styles.appRow}>
        <Image source={APP_ICON} style={styles.appIcon} />
        <Text style={[styles.appName, { color: colors.textSecondary }]}>
          Peepochat Pocket · {when}
        </Text>
      </View>
      <Text style={[styles.notificationTitle, { color: colors.text }]} numberOfLines={1}>
        {title}
      </Text>
      <Text style={[styles.notificationBody, { color: colors.textSecondary }]} numberOfLines={2}>
        {body}
      </Text>
    </View>
  )
}

export function NotificationsStep({
  direction,
  access,
  login,
  busy,
  onEnable,
  onOpenSettings,
  onSkip,
}: {
  direction: StepDirection
  access: NotificationAccess | null
  login: string
  busy: boolean
  onEnable: () => void
  onOpenSettings: () => void
  onSkip: () => void
}) {
  const blocked = access === 'blocked'
  return (
    <StepLayout
      direction={direction}
      title="Turn on notifications?"
      description="Peepochat can let you know when someone mentions you or a channel goes live, even while it's in the background."
      actions={
        <>
          {blocked ? (
            <PrimaryButton label="Open notification settings" onPress={onOpenSettings} />
          ) : (
            <PrimaryButton
              label="Turn on notifications"
              onPress={onEnable}
              busy={busy}
              disabled={access === null}
            />
          )}
          <SecondaryButton label="Not now" onPress={onSkip} disabled={busy} />
          <TrayNote>
            {blocked
              ? 'Android is blocking notifications from Peepochat. Turn them on in its settings, then come back.'
              : 'You can change this later in Settings → Notifications.'}
          </TrayNote>
        </>
      }
    >
      <View style={styles.previews}>
        <NotificationPreview
          title="joemama pinged you in #dhinkha"
          body={`@${login} any mods?`}
          when="now"
        />
        <NotificationPreview
          title="toastercat_ just went live!"
          body={formatLiveNotificationText('Just Chatting', 'cozy sunday stream')}
          when="2m"
        />
      </View>
    </StepLayout>
  )
}

const styles = StyleSheet.create({
  previews: {
    gap: Spacing.two,
  },
  notification: {
    borderRadius: Radius.xl,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three - 2,
    gap: 3,
  },
  appRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two - 2,
    marginBottom: 3,
  },
  appIcon: {
    width: 18,
    height: 18,
    borderRadius: 9,
  },
  appName: {
    fontSize: 12,
    fontFamily: Fonts.medium,
  },
  notificationTitle: {
    fontSize: 15,
    fontFamily: Fonts.semiBold,
  },
  notificationBody: {
    fontSize: 14,
    lineHeight: 19,
    fontFamily: Fonts.regular,
  },
})
