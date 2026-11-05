import { Image } from 'expo-image'
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native'

import {
  SettingsGroup,
  SettingsPage,
  SettingsSection,
} from '@/components/settings/settings-primitives'
import { Icon } from '@/components/ui/icon'
import { Fonts, Radius, Spacing } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'
import { pocketVersion } from '@/lib/peepochat/backup'

const APP_ICON = require('@/../assets/images/icon.png')
const OWO_SUPPORTER_BADGE = 'https://i.rcw.lol/u/VrPTF3.png'

const LINKS = {
  rcw: 'https://rcw.lol',
  bluesky: 'https://bsky.app/profile/rcw.lol',
  patreon: 'https://www.patreon.com/rcwowo',
  peepochat: 'https://chat.rcw.lol',
}

const CREDITS = [
  {
    name: 'Twitch',
    description: "The very platform you're chatting on.",
    href: 'https://www.twitch.tv',
  },
  { name: 'BetterTTV', href: 'https://betterttv.com' },
  { name: 'FrankerFaceZ', href: 'https://www.frankerfacez.com' },
  { name: '7TV', href: 'https://7tv.app' },
  {
    name: 'recent-messages',
    description: 'Provides chat history when you join a channel.',
    href: 'https://recent-messages.robotty.de/',
  },
  {
    name: 'api.ivr.fi',
    description: 'Provides some extra info in user cards.',
    href: 'https://api.ivr.fi/v2/docs',
  },
]

function open(url: string) {
  void Linking.openURL(url).catch(() => {})
}

function LinkRow({
  title,
  description,
  href,
}: {
  title: string
  description?: string
  href: string
}) {
  const colors = useTheme()
  return (
    <Pressable
      onPress={() => open(href)}
      accessibilityRole="link"
      android_ripple={{ color: colors.backgroundSelected }}
      style={styles.linkRow}
    >
      <View style={styles.linkText}>
        <Text style={[styles.linkTitle, { color: colors.text }]}>{title}</Text>
        {description ? (
          <Text style={[styles.linkDescription, { color: colors.textSecondary }]}>
            {description}
          </Text>
        ) : null}
      </View>
      <Icon name="open" size={16} color={colors.textSecondary} />
    </Pressable>
  )
}

export function AboutPage() {
  const colors = useTheme()
  return (
    <SettingsPage>
      <View style={styles.hero}>
        <Image source={APP_ICON} style={styles.icon} />
        <Text style={[styles.appName, { color: colors.text }]}>Peepochat Pocket</Text>
        <Text style={[styles.version, { color: colors.textSecondary }]}>v{pocketVersion()}</Text>
        <Pressable onPress={() => open(LINKS.peepochat)} accessibilityRole="link" hitSlop={8}>
          <Text style={[styles.heroLink, { color: colors.chatLink }]}>
            Mobile companion to Peepochat
          </Text>
        </Pressable>
      </View>

      <SettingsSection title="Developed by">
        <View
          style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}
        >
          <Text style={[styles.cardTitle, { color: colors.text }]}>rcwOwO</Text>
          <Text style={[styles.cardBody, { color: colors.textSecondary }]}>
            Peepochat is built by myself, rcwOwO. I love to build tools for both Twitch streamers
            and viewers.
          </Text>
          <View style={styles.cardLinks}>
            <Pressable onPress={() => open(LINKS.rcw)} accessibilityRole="link" hitSlop={8}>
              <Text style={styles.pinkLink}>rcw.lol</Text>
            </Pressable>
            <Pressable onPress={() => open(LINKS.bluesky)} accessibilityRole="link" hitSlop={8}>
              <Text style={styles.pinkLink}>Bluesky</Text>
            </Pressable>
          </View>
        </View>

        <Pressable
          onPress={() => open(LINKS.patreon)}
          accessibilityRole="link"
          style={({ pressed }) => [
            styles.card,
            styles.patreon,
            { backgroundColor: colors.card, borderColor: colors.cardBorder },
            pressed && { backgroundColor: colors.backgroundElement },
          ]}
        >
          <Image source={OWO_SUPPORTER_BADGE} style={styles.badge} contentFit="contain" />
          <View style={styles.patreonText}>
            <Text style={[styles.cardTitle, { color: colors.text }]}>Become an OwO+ member!</Text>
            <Text style={[styles.cardBody, { color: colors.textSecondary }]}>
              Help keep the project free for everyone and earn an exclusive badge next to your name
              for all Peepochat users!
            </Text>
          </View>
          <Icon name="open" size={16} color={colors.textSecondary} />
        </Pressable>
      </SettingsSection>

      <SettingsSection
        title="Services we rely on"
        description="Peepochat wouldn't work without these projects and services."
      >
        <SettingsGroup>
          {CREDITS.map((credit) => (
            <LinkRow
              key={credit.name}
              title={credit.name}
              description={credit.description}
              href={credit.href}
            />
          ))}
        </SettingsGroup>
      </SettingsSection>
    </SettingsPage>
  )
}

const styles = StyleSheet.create({
  hero: {
    alignItems: 'center',
    gap: 2,
    paddingVertical: Spacing.three,
  },
  icon: {
    width: 72,
    height: 72,
    borderRadius: 18,
    marginBottom: Spacing.two,
  },
  appName: {
    fontSize: 20,
    fontFamily: Fonts.bold,
  },
  version: {
    fontSize: 13,
    fontFamily: Fonts.medium,
    fontVariant: ['tabular-nums'],
  },
  heroLink: {
    marginTop: Spacing.one,
    fontSize: 14,
    fontFamily: Fonts.medium,
  },
  card: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  cardTitle: {
    fontSize: 15,
    fontFamily: Fonts.semiBold,
  },
  cardBody: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: Fonts.regular,
  },
  cardLinks: {
    flexDirection: 'row',
    gap: Spacing.three,
    marginTop: Spacing.one,
  },
  pinkLink: {
    color: '#ED5EA6',
    fontSize: 14,
    fontFamily: Fonts.semiBold,
  },
  patreon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three - 4,
  },
  badge: {
    width: 40,
    height: 40,
  },
  patreonText: {
    flex: 1,
    gap: 2,
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three - 4,
    minHeight: 52,
    paddingHorizontal: 18,
    paddingVertical: Spacing.three - 6,
  },
  linkText: {
    flex: 1,
    gap: 2,
  },
  linkTitle: {
    fontSize: 15,
    fontFamily: Fonts.medium,
  },
  linkDescription: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: Fonts.regular,
  },
})
