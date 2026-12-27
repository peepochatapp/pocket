import { Directory, File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import { useState } from 'react'
import { Alert, Platform, StyleSheet, Text, View } from 'react-native'

import {
  SettingsButtonRow,
  SettingsGroup,
  SettingsPage,
  SettingsSection,
} from '@/components/settings/settings-primitives'
import { LoadingIndicator } from '@/components/ui/loading-indicator'
import { Fonts, Spacing } from '@/constants/theme'
import { usePeepochat } from '@/context/peepochat-context'
import { useTheme } from '@/hooks/use-theme'
import {
  backupFileName,
  createBackup,
  parseBackup,
  type ParsedBackup,
} from '@/lib/peepochat/backup'
import { showSnackbar, showUndoSnackbar } from '@/lib/ui/snackbar'

const INCLUDED = [
  {
    title: 'Account info',
    description: 'Your Twitch name and picture. Sign-in tokens are never included.',
  },
  {
    title: 'Channels',
    description: 'Your channel list and its order.',
  },
  {
    title: 'Preferences',
    description: 'Appearance, chat, ping, and nickname settings.',
  },
  {
    title: 'Peepochat settings',
    description:
      "Backups work in both Pocket and Peepochat. Splits with two channels work in both. Settings one app doesn't have are left alone, so larger splits and player settings carry through Pocket untouched.",
  },
] as const

type Busy = 'save' | 'share' | 'restore' | null

function isCancel(error: unknown) {
  return error instanceof Error && /cancel/i.test(error.message)
}

function describeBackup(backup: ParsedBackup) {
  const { summary } = backup
  const lines: string[] = []
  const from = summary.source === 'pocket' ? 'Peepochat Pocket' : 'Peepochat'
  lines.push(
    summary.appVersion
      ? `From ${from} v${summary.appVersion.replace(/ \(Pocket\)$/, '')}`
      : `From ${from}`,
  )
  if (summary.exportedAt) lines.push(`Saved ${new Date(summary.exportedAt).toLocaleString()}`)
  if (summary.accountLogin) lines.push(`Account: @${summary.accountLogin}`)
  lines.push(
    `${summary.channelCount} channel${summary.channelCount === 1 ? '' : 's'}, ` +
      `${summary.pingRuleCount} custom ping${summary.pingRuleCount === 1 ? '' : 's'}, ` +
      `${summary.nicknameCount} nickname${summary.nicknameCount === 1 ? '' : 's'}`,
  )
  return lines.join('\n')
}

export function DataPage() {
  const colors = useTheme()
  const { config, account, restoreBackup, resetSettings, restoreSettings, deleteAllData } =
    usePeepochat()
  const [busy, setBusy] = useState<Busy>(null)

  const run = async (kind: Exclude<Busy, null>, task: () => Promise<void>) => {
    if (busy) return
    setBusy(kind)
    try {
      await task()
    } catch (error) {
      if (!isCancel(error)) {
        Alert.alert('Something went wrong', error instanceof Error ? error.message : String(error))
      }
    } finally {
      setBusy(null)
    }
  }

  const saveToDevice = () =>
    run('save', async () => {
      const directory = await Directory.pickDirectoryAsync()
      const file = directory.createFile(backupFileName(), 'application/json')
      file.write(createBackup(config))
      showSnackbar({ message: `Backup saved as ${file.name ?? backupFileName()}`, icon: 'save' })
    })

  const share = () =>
    run('share', async () => {
      if (!(await Sharing.isAvailableAsync()))
        throw new Error("Sharing isn't available on this device.")
      const file = new File(Paths.cache, backupFileName())
      if (file.exists) file.delete()
      file.create()
      file.write(createBackup(config))
      await Sharing.shareAsync(file.uri, {
        mimeType: 'application/json',
        dialogTitle: 'Share Peepochat backup',
      })
    })

  const restore = () =>
    run('restore', async () => {
      const picked = await File.pickFileAsync({
        mimeTypes: ['application/json', 'text/plain', '*/*'],
      })
      if (picked.canceled) return
      const backup = parseBackup(await picked.result.text())
      const differentAccount =
        backup.summary.accountLogin && account && backup.summary.accountLogin !== account.login
          ? `\n\nThis backup is from @${backup.summary.accountLogin}. You'll stay signed in as @${account.login}.`
          : ''
      Alert.alert(
        'Restore this backup?',
        `${describeBackup(backup)}\n\nYour current channels and settings will be replaced.${differentAccount}`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Restore',
            style: 'destructive',
            onPress: () => {
              restoreBackup(backup)
              showSnackbar({ message: 'Backup restored', icon: 'restore' })
            },
          },
        ],
      )
    })

  const confirmReset = () =>
    Alert.alert(
      'Reset all settings?',
      'Every setting goes back to its default. Your channels and sign-in stay.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: () => {
            const before = config
            resetSettings()
            showUndoSnackbar('Settings reset to defaults', () => restoreSettings(before), 'reset')
          },
        },
      ],
    )

  const confirmDelete = () =>
    Alert.alert(
      'Delete all data?',
      'This signs you out and removes your channels and settings from this device. It cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => void deleteAllData() },
      ],
    )

  const spinner = <LoadingIndicator color={colors.chatLink} size={24} accessible={false} />

  return (
    <SettingsPage>
      <SettingsSection title="What's included" description="Everything a backup holds.">
        <SettingsGroup>
          {INCLUDED.map((item) => (
            <View key={item.title} style={styles.item}>
              <Text style={[styles.itemTitle, { color: colors.text }]}>{item.title}</Text>
              <Text style={[styles.itemDescription, { color: colors.textSecondary }]}>
                {item.description}
              </Text>
            </View>
          ))}
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection
        title="Backup & restore"
        description="Save a snapshot, or replace your current setup with one from Pocket or Peepochat."
      >
        <SettingsGroup>
          {Platform.OS === 'android' ? (
            <SettingsButtonRow
              icon="save"
              label="Save backup to device"
              onPress={saveToDevice}
              disabled={busy !== null}
              busy={busy === 'save'}
              trailing={busy === 'save' ? spinner : null}
            />
          ) : null}
          <SettingsButtonRow
            icon="share"
            label="Share backup"
            onPress={share}
            disabled={busy !== null}
            busy={busy === 'share'}
            trailing={busy === 'share' ? spinner : null}
          />
          <SettingsButtonRow
            icon="restore"
            label="Restore backup"
            onPress={restore}
            disabled={busy !== null}
            busy={busy === 'restore'}
            trailing={busy === 'restore' ? spinner : null}
          />
        </SettingsGroup>
      </SettingsSection>

      <SettingsSection title="Danger zone">
        <SettingsGroup>
          <SettingsButtonRow
            icon="reset"
            label="Reset all settings"
            description="Channels and sign-in stay."
            destructive
            onPress={confirmReset}
          />
          <SettingsButtonRow
            icon="delete"
            label="Delete all data"
            description="Signs you out and clears this device."
            destructive
            onPress={confirmDelete}
          />
        </SettingsGroup>
      </SettingsSection>
    </SettingsPage>
  )
}

const styles = StyleSheet.create({
  item: {
    paddingHorizontal: 18,
    paddingVertical: Spacing.three - 4,
    gap: 2,
  },
  itemTitle: {
    fontSize: 15,
    fontFamily: Fonts.medium,
  },
  itemDescription: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: Fonts.regular,
  },
})
