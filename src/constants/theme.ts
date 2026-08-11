import '@/global.css';

import { Platform } from 'react-native';

import { FontFamily } from '@/constants/fonts';

export const Colors = {
  light: {
    text: '#251820',
    textSecondary: '#7A6B76',
    background: '#FFFFFF',
    backgroundElement: '#F5F0F4',
    backgroundSelected: '#EDE4EB',
    border: '#E6DCE3',
    primary: '#7B2CBF',
    primaryForeground: '#FBF7FC',
    sidebar: '#FBFBFB',
    sidebarText: '#251820',
    chatBackground: '#FBF8FA',
    chatRowAlt: '#F3EDF2',
    chatTimestamp: '#8A7A86',
    chatLink: '#6B21A8',
    destructive: '#D92D20',
    live: '#EB0400',
  },
  dark: {
    text: '#F7F2F6',
    textSecondary: '#B5A6B1',
    background: '#1A1218',
    backgroundElement: '#2A1F27',
    backgroundSelected: '#3A2C36',
    border: '#3F3340',
    primary: '#9B4DCA',
    primaryForeground: '#FBF7FC',
    sidebar: '#211821',
    sidebarText: '#F7F2F6',
    chatBackground: '#171117',
    chatRowAlt: '#1F171E',
    chatTimestamp: '#9A8896',
    chatLink: '#C084FC',
    destructive: '#F97066',
    live: '#EB0400',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = {
  ...FontFamily,
  sans: FontFamily.regular,
  serif: Platform.select({
    web: 'var(--font-serif)',
    default: 'serif',
  })!,
  rounded: FontFamily.regular,
  mono: Platform.select({
    ios: 'ui-monospace',
    android: 'monospace',
    web: 'var(--font-mono)',
    default: 'monospace',
  })!,
} as const;

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const Radius = {
  sm: 6,
  md: 10,
  lg: 14,
  xl: 22,
} as const;

export const ChatMetrics = {
  fontSize: 14,
  lineHeight: 18,
  emoteSize: 28,
  badgeSize: 18,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
