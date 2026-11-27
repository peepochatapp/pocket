import { FontFamily } from '@/constants/fonts'

export const Colors = {
  light: {
    text: '#0C090C',
    textSecondary: '#7E6681',
    background: '#FCF4FC',
    backgroundElement: '#F7E7F7',
    backgroundSelected: '#EDE1ED',
    border: '#EDE1ED',
    divider: '#EDE1ED',
    primary: '#8200DB',
    primaryForeground: '#FAF5FF',
    primaryContainer: '#F0DBFF',
    onPrimaryContainer: '#3B0764',
    secondaryContainer: '#EEDDEF',
    onSecondaryContainer: '#2A1A2D',
    inverseSurface: '#352D36',
    inverseOnSurface: '#F9EEF9',
    inversePrimary: '#DDB8FF',
    sidebar: '#FCF4FC',
    sidebarText: '#0C090C',
    chromeButton: '#F7E7F7',
    chromeButtonBorder: '#EDE1ED',
    inputBorder: '#E4D3E4',
    chatBackground: '#FEF8FE',
    chatRowAlt: '#FAEDFA',
    chatMessage: '#251B26',
    chatTimestamp: '#816984',
    chatColon: '#816984',
    chatLink: '#7017B6',
    chatNotice: '#F8ECF8',
    chatAnnouncementBody: '#FBF1FB',
    chatMentionHighlight: 'rgba(130, 0, 219, 0.12)',
    chatSubBorder: '#9146FF',
    chatRaidBorder: '#EB0400',
    chatFirstMessage: '#00A865',
    chatAutomod: '#EB0400',
    shineBase: '#6E11B0',
    shine: '#8E44C3',
    destructive: '#E7000B',
    live: '#EB0400',
    ping: '#F23F43',
    overlay: 'rgba(20, 8, 22, 0.35)',
    sheetBackdrop: 'rgba(20, 8, 22, 0.42)',
    card: '#FFFFFF',
    cardBorder: '#EDE1ED',
    tray: '#F4E8F4',
  },
  dark: {
    text: '#FAFAFA',
    textSecondary: '#AE9AB0',
    background: '#1D161E',
    backgroundElement: '#272028',
    backgroundSelected: '#332E35',
    border: '#332E35',
    divider: '#2A252C',
    primary: '#6E11B0',
    primaryForeground: '#FAF5FF',
    primaryContainer: '#56207F',
    onPrimaryContainer: '#F2DEFF',
    secondaryContainer: '#3F3342',
    onSecondaryContainer: '#EFDEF1',
    inverseSurface: '#EDE1ED',
    inverseOnSurface: '#2A232B',
    inversePrimary: '#8200DB',
    sidebar: '#1D161E',
    sidebarText: '#FAFAFA',
    chromeButton: '#272028',
    chromeButtonBorder: '#312C33',
    inputBorder: '#332E35',
    chatBackground: '#120D13',
    chatRowAlt: '#1A141B',
    chatMessage: '#EAE6EA',
    chatTimestamp: '#A18EA3',
    chatColon: '#A18EA3',
    chatLink: '#B989F6',
    chatNotice: '#1E1720',
    chatAnnouncementBody: '#19121A',
    chatMentionHighlight: 'rgba(173, 70, 255, 0.16)',
    chatSubBorder: '#BF94FF',
    chatRaidBorder: '#FF6B6B',
    chatFirstMessage: '#00DB84',
    chatAutomod: '#FF6B6B',
    shineBase: '#6E11B0',
    shine: '#8E44C3',
    destructive: '#FF6467',
    live: '#EB0400',
    ping: '#F23F43',
    overlay: 'rgba(0, 0, 0, 0.35)',
    sheetBackdrop: 'rgba(0, 0, 0, 0.55)',
    card: '#1D181F',
    cardBorder: '#2A252C',
    tray: '#151016',
  },
} as const

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark
export type ThemeColors = Record<ThemeColor, string>

export const Fonts = FontFamily

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const

export const Radius = {
  sm: 6,
  md: 10,
  lg: 14,
  xl: 22,
} as const

export const Shape = {
  extraSmall: 4,
  small: 8,
  medium: 12,
  large: 16,
  largeIncreased: 20,
  extraLarge: 28,
  extraLargeIncreased: 32,
  full: 999,
} as const

function spring(dampingRatio: number, stiffness: number) {
  return { stiffness, damping: dampingRatio * 2 * Math.sqrt(stiffness), mass: 1 }
}

export const Motion = {
  fastSpatial: spring(0.6, 800),
  spatial: spring(0.8, 380),
  slowSpatial: spring(0.8, 200),
  fastEffects: spring(1, 3800),
  effects: spring(1, 1600),
  slowEffects: spring(1, 800),
} as const

export const ShineBorderWidth = 2

export const PressedOpacity = {
  filled: 0.85,
  icon: 0.6,
} as const

export const ChatMetrics = {
  fontSize: 14,
  lineHeight: 20,
  emoteSize: 28,
  badgeSize: 18,
} as const
