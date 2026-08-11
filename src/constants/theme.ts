import '@/global.css';

import { Platform } from 'react-native';

import { FontFamily } from '@/constants/fonts';

export const Colors = {
  light: {
    text: '#0C090C',
    textSecondary: '#79697B',
    background: '#FFFFFF',
    backgroundElement: '#F3F1F3',
    backgroundSelected: '#E7E4E7',
    border: '#E7E4E7',
    primary: '#8200DB',
    primaryForeground: '#FAF5FF',
    sidebar: '#FAFAFA',
    sidebarText: '#0C090C',
    chromeButton: '#F3F1F3',
    chromeButtonBorder: '#E7E4E7',
    chatBackground: '#FBFAFB',
    chatRowAlt: '#F1EFF1',
    chatTimestamp: '#837585',
    chatLink: '#7017B6',
    destructive: '#E7000B',
    live: '#EB0400',
  },
  dark: {
    text: '#FAFAFA',
    textSecondary: '#A89EA9',
    background: '#1D161E',
    backgroundElement: '#2A212C',
    backgroundSelected: '#332E35',
    border: '#332E35',
    primary: '#6E11B0',
    primaryForeground: '#FAF5FF',
    sidebar: '#1D161E',
    sidebarText: '#FAFAFA',
    chromeButton: '#272028',
    chromeButtonBorder: '#332E35',
    chatBackground: '#120D13',
    chatRowAlt: '#1D171E',
    chatTimestamp: '#9F94A0',
    chatLink: '#B989F6',
    destructive: '#FF6467',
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
