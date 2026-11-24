import { StyleSheet, Text, View } from 'react-native'

import { ChannelAvatar } from '@/components/chrome/channel-avatar'
import {
  PrimaryButton,
  SecondaryButton,
  StepLayout,
  TrayNote,
  type StepDirection,
} from '@/components/onboarding/onboarding-parts'
import { Fonts, Radius, Spacing } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'
import type { ParsedBackup } from '@/lib/peepochat/backup'
import type { TwitchChannel } from '@/lib/peepochat/config'

const AVATAR_LIMIT = 10

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

function formatSavedAt(value: string | null) {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return `Saved ${date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`
}

export function ChannelStrip({ channels }: { channels: TwitchChannel[] }) {
  const colors = useTheme()
  const shown = channels.slice(0, AVATAR_LIMIT)
  const rest = channels.length - shown.length
  return (
    <View style={styles.strip}>
      {shown.map((channel) => (
        <ChannelAvatar
          key={channel.login}
          login={channel.login}
          uri={channel.profileImageUrl}
          size={36}
        />
      ))}
      {rest > 0 ? (
        <View style={[styles.more, { backgroundColor: colors.backgroundElement }]}>
          <Text style={[styles.moreText, { color: colors.textSecondary }]}>+{rest}</Text>
        </View>
      ) : null}
    </View>
  )
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  const colors = useTheme()
  return (
    <View style={styles.summaryRow}>
      <Text style={[styles.summaryLabel, { color: colors.text }]}>{label}</Text>
      <Text style={[styles.summaryValue, { color: colors.textSecondary }]}>{value}</Text>
    </View>
  )
}

export function BackupReviewStep({
  direction,
  backup,
  busy,
  error,
  onRestore,
  onChooseAnother,
}: {
  direction: StepDirection
  backup: ParsedBackup
  busy: boolean
  error: string | null
  onRestore: () => void
  onChooseAnother: () => void
}) {
  const colors = useTheme()
  const { summary } = backup
  const account = backup.config.twitch.account
  const channels = backup.config.twitch.channels
  const from = summary.source === 'pocket' ? 'Peepochat Pocket' : 'Peepochat'
  const version = summary.appVersion?.replace(/ \(Pocket\)$/, '')
  const savedAt = formatSavedAt(summary.exportedAt)
  const divider = { borderTopColor: colors.cardBorder }

  return (
    <StepLayout
      direction={direction}
      title="Restore this backup?"
      description="Peepochat will set up your channels and settings from this file, then you'll sign in with Twitch."
      actions={
        <>
          <PrimaryButton label="Restore and sign in" onPress={onRestore} busy={busy} />
          <SecondaryButton
            label="Choose a different file"
            icon="restore"
            onPress={onChooseAnother}
            disabled={busy}
          />
          {error ? <TrayNote error>{error}</TrayNote> : null}
        </>
      }
    >
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
        <View style={styles.accountRow}>
          <ChannelAvatar login={account?.login ?? 'pc'} uri={account?.profileImageUrl} size={44} />
          <View style={styles.accountText}>
            <Text style={[styles.accountName, { color: colors.text }]} numberOfLines={1}>
              {account ? account.displayName || account.login : `A ${from} backup`}
            </Text>
            <Text style={[styles.accountMeta, { color: colors.textSecondary }]} numberOfLines={2}>
              {savedAt ?? `From ${from}`}
            </Text>
          </View>
        </View>

        <View style={[styles.section, divider]}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            {plural(channels.length, 'channel')}
          </Text>
          {channels.length > 0 ? (
            <ChannelStrip channels={channels} />
          ) : (
            <Text style={[styles.accountMeta, { color: colors.textSecondary }]}>
              {"No channels. You'll pick some after signing in."}
            </Text>
          )}
        </View>

        <View style={[styles.section, styles.summary, divider]}>
          <SummaryRow label="Custom pings" value={String(summary.pingRuleCount)} />
          <SummaryRow label="Nicknames" value={String(summary.nicknameCount)} />
          <SummaryRow
            label="Appearance"
            value={backup.hasAppearance ? 'Included' : 'Not in this backup'}
          />
        </View>

        {savedAt ? (
          <Text style={[styles.footnote, divider, { color: colors.textSecondary }]}>
            Made with {from}
            {version ? ` ${version}` : ''}
          </Text>
        ) : null}
      </View>
    </StepLayout>
  )
}

export function RestoreSignInStep({
  direction,
  channels,
  busy,
  status,
  error,
  onSignIn,
}: {
  direction: StepDirection
  channels: TwitchChannel[]
  busy: boolean
  status: string | null
  error: string | null
  onSignIn: () => void
}) {
  const colors = useTheme()
  return (
    <StepLayout
      direction={direction}
      title="Sign in to finish restoring"
      description="Backups never include your Twitch sign-in. Use the account you want on this device."
      actions={
        <>
          <PrimaryButton label="Sign in with Twitch" onPress={onSignIn} busy={busy} />
          {error ? (
            <TrayNote error>{error}</TrayNote>
          ) : status ? (
            <TrayNote>{status}</TrayNote>
          ) : null}
        </>
      }
    >
      {channels.length > 0 ? (
        <View
          style={[
            styles.card,
            styles.readyCard,
            { backgroundColor: colors.card, borderColor: colors.cardBorder },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            {plural(channels.length, 'channel')} ready to go
          </Text>
          <ChannelStrip channels={channels} />
        </View>
      ) : null}
    </StepLayout>
  )
}

const styles = StyleSheet.create({
  card: {
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  readyCard: {
    padding: Spacing.three,
    gap: Spacing.three - 4,
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three - 4,
    padding: Spacing.three,
  },
  accountText: {
    flex: 1,
    gap: 2,
  },
  accountName: {
    fontSize: 17,
    fontFamily: Fonts.bold,
  },
  accountMeta: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: Fonts.regular,
  },
  section: {
    borderTopWidth: StyleSheet.hairlineWidth,
    padding: Spacing.three,
    gap: Spacing.three - 4,
  },
  sectionTitle: {
    fontSize: 15,
    fontFamily: Fonts.semiBold,
  },
  strip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  more: {
    height: 36,
    minWidth: 36,
    borderRadius: 18,
    paddingHorizontal: Spacing.two,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moreText: {
    fontSize: 13,
    fontFamily: Fonts.semiBold,
  },
  summary: {
    gap: Spacing.two,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Spacing.three,
  },
  summaryLabel: {
    fontSize: 15,
    fontFamily: Fonts.regular,
  },
  summaryValue: {
    fontSize: 15,
    fontFamily: Fonts.medium,
  },
  footnote: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three - 4,
    fontSize: 12,
    fontFamily: Fonts.regular,
  },
})
