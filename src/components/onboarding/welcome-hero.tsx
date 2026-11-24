import { BlurTargetView, BlurView } from 'expo-blur'
import { Image, type ImageSource } from 'expo-image'
import { useEffect, useRef, useState } from 'react'
import {
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewInstance,
  type ViewStyle,
} from 'react-native'
import Animated, { FadeInDown, LinearTransition } from 'react-native-reanimated'

import {
  CHANNEL_GAP,
  CHANNEL_ICON_SIZE,
  SIDEBAR_RAIL_WIDTH,
  TOP_BAR_HEIGHT,
} from '@/components/chrome/constants'
import { Icon } from '@/components/ui/icon'
import { ChatMetrics, Fonts, Radius, Spacing } from '@/constants/theme'
import { usePerformance } from '@/context/performance-context'
import { readableUsernameColor } from '@/lib/chat/username-color'
import { useResolvedScheme, useTheme } from '@/hooks/use-theme'

type Emote = { source: ImageSource; aspect: number }

const EMOTES = {
  KEKW: {
    source: require('@/../assets/images/onboarding/KEKW.webp'),
    aspect: 1,
  },
  catJAM: {
    source: require('@/../assets/images/onboarding/catJAM.webp'),
    aspect: 1,
  },
  MikuStare: {
    source: require('@/../assets/images/onboarding/MikuStare.webp'),
    aspect: 1,
  },
  Sadge: {
    source: require('@/../assets/images/onboarding/Sadge.webp'),
    aspect: 168 / 128,
  },
  om: { source: require('@/../assets/images/onboarding/om.webp'), aspect: 4 },
  widepeepoHappy: {
    source: require('@/../assets/images/onboarding/widepeepoHappy.webp'),
    aspect: 3,
  },
} satisfies Record<string, Emote>

type Part = string | Emote
type Message = { user: string; color: string; parts: Part[] }

const MESSAGES: Message[] = [
  {
    user: 'joemama',
    color: '#7fd97f',
    parts: ['any mods? ', EMOTES.MikuStare],
  },
  {
    user: 'catgoesMEOW',
    color: '#8ab4ff',
    parts: [EMOTES.om, ' bro genuinely who asked'],
  },
  {
    user: 'F0RTNITE_BAWLS',
    color: '#c77dff',
    parts: [EMOTES.widepeepoHappy, ' awww so wholesome'],
  },
  {
    user: 'HappyTacos',
    color: '#f4a261',
    parts: ['im nothing like that depressedtacos guy'],
  },
  {
    user: 'SadTacos',
    color: '#56cfe1',
    parts: ['i hate that happytacos guy ', EMOTES.Sadge],
  },
  {
    user: '34_rules',
    color: '#ffd166',
    parts: [EMOTES.KEKW, EMOTES.KEKW, EMOTES.KEKW, EMOTES.KEKW],
  },
  { user: 'clipdNshipd', color: '#e76f51', parts: ['CLIP IT ', EMOTES.KEKW] },
  {
    user: 'JustAChill_guy',
    color: '#ff8fab',
    parts: [EMOTES.catJAM, ' yo this beat goes hard ngl'],
  },
  {
    user: 'how_do_i_exist9',
    color: '#a8dadc',
    parts: ['how do I add a second channel? no like really'],
  },
  {
    user: 'MikuDayo01',
    color: '#ffb703',
    parts: [EMOTES.MikuStare, ' I LOVE HATSUNE MIKU!!!!!'],
  },
  {
    user: 'queen_nefer',
    color: '#7fd97f',
    parts: ['NEFER MY QUEENNNN omggggg'],
  },
  {
    user: 'Trackpadgamer0',
    color: '#ffd166',
    parts: [EMOTES.om, ' you use a mouse there aint no way'],
  },
]

const CHANNELS = [
  {
    key: 'rcwowo',
    source: require('@/../assets/images/onboarding/rcwowo.png'),
  },
  {
    key: 'dhinkha',
    source: require('@/../assets/images/onboarding/dhinkha.png'),
    active: true,
  },
  {
    key: 'toastercat',
    source: require('@/../assets/images/onboarding/toastercat_.png'),
    live: true,
    unread: true,
  },
  {
    key: 'xrayc4',
    source: require('@/../assets/images/onboarding/xrayc4.png'),
    pings: 2,
  },
]

const ACTIVE_CHANNEL = CHANNELS.find((channel) => channel.active) ?? CHANNELS[0]

const TILT_DEG = 0
const TILT = (Math.abs(TILT_DEG) * Math.PI) / 180
const TILT_MARGIN = TILT_DEG ? 8 : 0
const TICK_MS = 1700
const EMOTE_SIZE = ChatMetrics.emoteSize
const PILL_WIDTH = 8
const ROW_PADDING = 4
const CHAT_PADDING_BOTTOM = 8

// A light blur over the whole slice keeps it in the background. Intensity also
// sets the tint, so it stays low and the radius comes from a reduction factor
// of 1 (radius = intensity) on Android.
const BLUR = 4
const FADE_HEIGHT = 0.55
const WINDOW_MAX_WIDTH = 760
const WINDOW_MAX_HEIGHT = 900
const COMPOSER_HEIGHT = 44

type Row = { id: number; message: Message; time: string; animate: boolean }

function timeLabel(offsetMinutes: number) {
  const date = new Date(Date.now() - offsetMinutes * 60_000)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

function messageFor(id: number) {
  return MESSAGES[((id % MESSAGES.length) + MESSAGES.length) % MESSAGES.length]
}

function initialRows(count: number): Row[] {
  return Array.from({ length: count }, (_, index) => ({
    id: index,
    message: messageFor(index),
    time: timeLabel(count - index > 4 ? 1 : 0),
    animate: true,
  }))
}

function backfillRows(rows: Row[], count: number): Row[] {
  const firstId = rows[0].id
  const older = Array.from({ length: count - rows.length }, (_, index) => {
    const id = firstId - (count - rows.length) + index
    return { id, message: messageFor(id), time: timeLabel(1), animate: false }
  })
  return [...older, ...rows]
}

function rowsToFill(height: number, fontScale: number) {
  const minRowHeight = ROW_PADDING * 2 + ChatMetrics.lineHeight * Math.min(1, fontScale)
  return Math.ceil((height - CHAT_PADDING_BOTTOM) / minRowHeight) + 1
}

const SLOT = Math.round(ChatMetrics.fontSize * 0.8)
const EMOTE_TOP = Math.round(SLOT - ChatMetrics.fontSize * 0.3 - EMOTE_SIZE / 2)

function InlineEmote({ emote }: { emote: Emote }) {
  const slot = SLOT
  const top = EMOTE_TOP
  const width = Math.round(EMOTE_SIZE * emote.aspect)
  return (
    <View style={{ width: width + 2, height: slot }}>
      <Image
        source={emote.source}
        style={{
          position: 'absolute',
          left: 0,
          top,
          width,
          height: EMOTE_SIZE,
        }}
        contentFit="contain"
      />
    </View>
  )
}

function ChatLine({ row }: { row: Row }) {
  const colors = useTheme()
  const { message } = row
  return (
    <Text style={[styles.line, { color: colors.chatMessage }]}>
      <Text style={[styles.time, { color: colors.chatTimestamp }]}>{row.time} </Text>
      <Text
        style={[
          styles.user,
          {
            color: readableUsernameColor(message.color, message.user, colors.chatBackground),
          },
        ]}
      >
        {message.user}
      </Text>
      <Text style={{ color: colors.chatColon }}>: </Text>
      {message.parts.map((part, index) =>
        typeof part === 'string' ? part : <InlineEmote key={index} emote={part} />,
      )}
    </Text>
  )
}

function Rail({ top, left }: { top: number; left: number }) {
  const colors = useTheme()
  return (
    <View
      style={[styles.rail, { backgroundColor: colors.sidebar, paddingTop: top, paddingLeft: left }]}
    >
      {CHANNELS.map((channel) => (
        <View key={channel.key} style={styles.railItem}>
          {channel.active || channel.unread ? (
            <View
              style={[
                styles.pill,
                {
                  backgroundColor: colors.sidebarText,
                  height: channel.active ? 36 : PILL_WIDTH,
                },
              ]}
            />
          ) : null}
          <View
            style={[
              styles.tile,
              {
                backgroundColor: colors.backgroundElement,
                borderRadius: channel.active ? Radius.lg : CHANNEL_ICON_SIZE / 2,
              },
            ]}
          >
            <Image source={channel.source} style={StyleSheet.absoluteFill} contentFit="cover" />
          </View>
          {channel.pings ? (
            <View
              style={[styles.ping, { backgroundColor: colors.ping, borderColor: colors.sidebar }]}
            >
              <Text style={styles.pingText}>{channel.pings}</Text>
            </View>
          ) : null}
          {channel.live ? (
            <View
              style={[styles.live, { backgroundColor: colors.live, borderColor: colors.sidebar }]}
            >
              <Text style={styles.liveText}>LIVE</Text>
            </View>
          ) : null}
        </View>
      ))}
    </View>
  )
}

function useFeedRows(height: number | null) {
  const { reduceMotion } = usePerformance()
  const { fontScale } = useWindowDimensions()
  const [rows, setRows] = useState<Row[] | null>(null)
  const count = height ? rowsToFill(height, fontScale) : 0

  if (count > 0 && !rows) setRows(initialRows(count))
  else if (rows && rows.length < count) setRows(backfillRows(rows, count))

  useEffect(() => {
    if (reduceMotion || count === 0) return
    const timer = setInterval(() => {
      setRows((current) => {
        if (!current) return current
        const id = current[current.length - 1].id + 1
        return [
          ...current.slice(-(count - 1)),
          { id, message: messageFor(id), time: timeLabel(0), animate: true },
        ]
      })
    }, TICK_MS)
    return () => clearInterval(timer)
  }, [reduceMotion, count])

  return rows
}

function FeedRows({ rows }: { rows: Row[] }) {
  return rows.map((row) => (
    <Animated.View
      key={row.id}
      entering={row.animate ? FadeInDown.duration(260) : undefined}
      layout={LinearTransition.duration(260)}
      style={styles.row}
    >
      <ChatLine row={row} />
    </Animated.View>
  ))
}

function useMeasuredSize() {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout
    setSize((current) =>
      current && current.width === width && current.height === height ? current : { width, height },
    )
  }
  return [size, onLayout] as const
}

export function WelcomeHero({ topInset }: { topInset: number }) {
  const colors = useTheme()
  const [size, onLayout] = useMeasuredSize()
  const scheme = useResolvedScheme()
  const blurTarget = useRef<ViewInstance>(null)

  const canvas = size && {
    width: Math.ceil(size.width * Math.cos(TILT) + size.height * Math.sin(TILT)) + TILT_MARGIN,
    height: Math.ceil(size.width * Math.sin(TILT) + size.height * Math.cos(TILT)) + TILT_MARGIN,
  }
  const overhang = size &&
    canvas && {
      x: (canvas.width - size.width) / 2,
      y: (canvas.height - size.height) / 2,
    }
  const rows = useFeedRows(canvas ? canvas.height : null)

  return (
    <View
      style={styles.root}
      onLayout={onLayout}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <BlurTargetView ref={blurTarget} style={styles.fill}>
        {canvas && overhang && rows ? (
          <View
            style={[
              styles.canvas,
              {
                width: canvas.width,
                height: canvas.height,
                left: -overhang.x,
                top: -overhang.y,
                transform: [{ rotate: `${TILT_DEG}deg` }],
              },
            ]}
          >
            <Rail
              top={overhang.y + topInset + 12}
              left={overhang.x + size.height * Math.sin(TILT) * 0.5}
            />
            <View style={[styles.chat, { backgroundColor: colors.chatBackground }]}>
              <FeedRows rows={rows} />
            </View>
          </View>
        ) : null}
      </BlurTargetView>
      <BlurView
        pointerEvents="none"
        blurTarget={blurTarget}
        blurMethod="dimezisBlurViewSdk31Plus"
        blurReductionFactor={1}
        intensity={BLUR}
        tint={scheme === 'light' ? 'light' : 'dark'}
        style={styles.fill}
      />
      <View
        pointerEvents="none"
        style={[
          styles.fadeTop,
          {
            height: topInset + 48,
            experimental_backgroundImage: `linear-gradient(to bottom, ${colors.chatBackground}, transparent)`,
          },
        ]}
      />
      <View
        pointerEvents="none"
        style={[
          styles.fadeBottom,
          {
            experimental_backgroundImage: `linear-gradient(to bottom, transparent, ${colors.chatBackground})`,
          },
        ]}
      />
    </View>
  )
}

function ShowcaseTopBar() {
  const colors = useTheme()
  return (
    <View
      style={[
        styles.topBar,
        { backgroundColor: colors.sidebar, borderBottomColor: colors.divider },
      ]}
    >
      <View style={styles.topBarSlot}>
        <Icon name="menu" size={22} color={colors.text} />
      </View>
      <View style={styles.topBarCenter}>
        <Image source={ACTIVE_CHANNEL.source} style={styles.topBarAvatar} contentFit="cover" />
        <Text style={[styles.topBarTitle, { color: colors.text }]} numberOfLines={1}>
          {ACTIVE_CHANNEL.key}
        </Text>
      </View>
      <View style={styles.topBarSlot}>
        <Icon name="bell" size={22} color={colors.text} />
      </View>
    </View>
  )
}

function ShowcaseComposer() {
  const colors = useTheme()
  return (
    <View
      style={[
        styles.composer,
        { backgroundColor: colors.background, borderTopColor: colors.divider },
      ]}
    >
      <View
        style={[
          styles.composerInput,
          { backgroundColor: colors.chatBackground, borderColor: colors.inputBorder },
        ]}
      >
        <Text style={[styles.composerPlaceholder, { color: colors.textSecondary }]}>
          Send a message...
        </Text>
        <Icon name="emoji" size={22} color={colors.textSecondary} />
      </View>
      <View
        style={[
          styles.composerSend,
          {
            backgroundColor: colors.shineBase,
            borderColor: colors.shine,
            experimental_backgroundImage: `linear-gradient(to bottom, ${colors.shineBase}, ${colors.shine}, ${colors.shineBase})`,
          },
        ]}
      >
        <Icon name="send" size={20} color={colors.primaryForeground} />
      </View>
    </View>
  )
}

export function WelcomeShowcase({ style }: { style?: StyleProp<ViewStyle> }) {
  const colors = useTheme()
  const [size, onLayout] = useMeasuredSize()
  const rows = useFeedRows(size ? size.height : null)

  return (
    <View
      style={[styles.showcase, style]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View
        style={[
          styles.window,
          { backgroundColor: colors.chatBackground, borderColor: colors.cardBorder },
        ]}
      >
        <ShowcaseTopBar />
        <View style={styles.windowBody}>
          <Rail top={12} left={0} />
          <View
            style={[styles.chat, styles.windowChat, { backgroundColor: colors.chatBackground }]}
            onLayout={onLayout}
          >
            {rows ? <FeedRows rows={rows} /> : null}
            <View
              pointerEvents="none"
              style={[
                styles.windowFade,
                {
                  experimental_backgroundImage: `linear-gradient(to bottom, ${colors.chatBackground}, transparent)`,
                },
              ]}
            />
          </View>
        </View>
        <ShowcaseComposer />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    overflow: 'hidden',
  },
  fill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  canvas: {
    position: 'absolute',
    flexDirection: 'row',
  },
  rail: {
    alignItems: 'center',
    gap: CHANNEL_GAP,
  },
  railItem: {
    width: SIDEBAR_RAIL_WIDTH,
    height: CHANNEL_ICON_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    position: 'absolute',
    left: -PILL_WIDTH / 2,
    width: PILL_WIDTH,
    borderRadius: PILL_WIDTH / 2,
  },
  tile: {
    width: CHANNEL_ICON_SIZE,
    height: CHANNEL_ICON_SIZE,
    overflow: 'hidden',
  },
  ping: {
    position: 'absolute',
    top: -4,
    right: (SIDEBAR_RAIL_WIDTH - CHANNEL_ICON_SIZE) / 2 - 5,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 3,
    borderRadius: 9,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pingText: {
    color: '#FFFFFF',
    fontSize: 10,
    lineHeight: 12,
    fontFamily: Fonts.bold,
  },
  live: {
    position: 'absolute',
    bottom: -5,
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 2,
  },
  liveText: {
    color: '#FFFFFF',
    fontSize: 9,
    lineHeight: 11,
    fontFamily: Fonts.extraBold,
  },
  chat: {
    flex: 1,
    justifyContent: 'flex-end',
    paddingBottom: CHAT_PADDING_BOTTOM,
  },
  row: {
    paddingHorizontal: 12,
    paddingVertical: ROW_PADDING,
  },
  line: {
    fontSize: ChatMetrics.fontSize,
    lineHeight: ChatMetrics.lineHeight,
    fontFamily: Fonts.regular,
  },
  time: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  user: {
    fontFamily: Fonts.bold,
  },
  fadeTop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  showcase: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  window: {
    flex: 1,
    width: '100%',
    maxWidth: WINDOW_MAX_WIDTH,
    maxHeight: WINDOW_MAX_HEIGHT,
    borderRadius: Radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    boxShadow: '0 24px 64px rgba(0, 0, 0, 0.22)',
  },
  windowBody: {
    flex: 1,
    flexDirection: 'row',
  },
  windowChat: {
    overflow: 'hidden',
  },
  windowFade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 72,
  },
  topBar: {
    height: TOP_BAR_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  topBarSlot: {
    width: SIDEBAR_RAIL_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBarCenter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
  },
  topBarAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  topBarTitle: {
    flexShrink: 1,
    fontSize: 17,
    fontFamily: Fonts.bold,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three - 4,
    paddingVertical: Spacing.two + 2,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  composerInput: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: COMPOSER_HEIGHT,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingLeft: Spacing.three - 4,
    paddingRight: Spacing.three - 6,
  },
  composerPlaceholder: {
    flex: 1,
    fontSize: 15,
    fontFamily: Fonts.regular,
  },
  composerSend: {
    width: COMPOSER_HEIGHT,
    height: COMPOSER_HEIGHT,
    borderRadius: Radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  fadeBottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: `${FADE_HEIGHT * 100}%`,
  },
})
