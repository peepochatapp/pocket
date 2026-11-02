import type {
  ChatUpdateSpeed,
  KeepScreenOn,
  PerformanceConfig,
  SevenTvPause,
  SystemToggle,
} from '@/lib/peepochat/config'

/** Android settings that some performance options follow. */
export type SystemPerformanceState = {
  /** "Remove animations" is on. */
  reduceMotion: boolean
  /** Battery Saver is on. */
  powerSave: boolean
  /** Data Saver is on and Pocket isn't exempt. */
  dataSaver: boolean
}

/** What the app actually does, after battery saver and system settings are applied. */
export type EffectivePerformance = {
  batterySaver: boolean
  keepScreenOn: KeepScreenOn
  animateEmotes: boolean
  chatUpdateSpeed: ChatUpdateSpeed
  /** Load 1x emote images instead of 2x. */
  smallEmotes: boolean
  reduceMotion: boolean
  pauseSevenTvInBackground: SevenTvPause
}

export const CHAT_UPDATE_INTERVAL_MS: Record<ChatUpdateSpeed, number> = {
  smooth: 100,
  balanced: 250,
  battery: 500,
}

/** Battery saver never waits longer than this before pausing 7TV. */
const BATTERY_SAVER_SEVENTV_PAUSE: SevenTvPause = '1'

export function sevenTvPauseMs(value: SevenTvPause): number | null {
  return value === 'never' ? null : Number(value) * 60_000
}

export function followSystem(value: SystemToggle, system: boolean) {
  return value === 'system' ? system : value === 'on'
}

export function resolvePerformance(config: PerformanceConfig, system: SystemPerformanceState): EffectivePerformance {
  const batterySaver = followSystem(config.batterySaver, system.powerSave)
  const smallEmotes = config.emoteQuality === 'system' ? system.dataSaver : config.emoteQuality === 'low'
  const reduceMotion = followSystem(config.reduceMotion, system.reduceMotion)
  if (!batterySaver) {
    return {
      batterySaver,
      keepScreenOn: config.keepScreenOn,
      animateEmotes: config.animateEmotes,
      chatUpdateSpeed: config.chatUpdateSpeed,
      smallEmotes,
      reduceMotion,
      pauseSevenTvInBackground: config.pauseSevenTvInBackground,
    }
  }
  const pauseMs = sevenTvPauseMs(config.pauseSevenTvInBackground)
  return {
    batterySaver,
    keepScreenOn: 'off',
    animateEmotes: false,
    chatUpdateSpeed: 'battery',
    smallEmotes: true,
    reduceMotion: true,
    pauseSevenTvInBackground:
      pauseMs !== null && pauseMs <= sevenTvPauseMs(BATTERY_SAVER_SEVENTV_PAUSE)!
        ? config.pauseSevenTvInBackground
        : BATTERY_SAVER_SEVENTV_PAUSE,
  }
}
