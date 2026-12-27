import type {
  ChatUpdateSpeed,
  KeepScreenOn,
  PerformanceConfig,
  SevenTvPause,
  SystemToggle,
} from '@/lib/peepochat/config'

export type SystemPerformanceState = {
  reduceMotion: boolean
  powerSave: boolean
  dataSaver: boolean
  slowDevice: boolean
}

export type EffectivePerformance = {
  batterySaver: boolean
  keepScreenOn: KeepScreenOn
  animateEmotes: boolean
  chatUpdateSpeed: ChatUpdateSpeed
  smallEmotes: boolean
  reduceMotion: boolean
  pauseSevenTvInBackground: SevenTvPause
}

export const CHAT_UPDATE_INTERVAL_MS: Record<ChatUpdateSpeed, number> = {
  smooth: 100,
  balanced: 250,
  battery: 500,
}

const BATTERY_SAVER_SEVENTV_PAUSE: SevenTvPause = '1'
const SLOW_DEVICE_BELOW_KHZ = 2_300_000

export function isSlowCpu(maxFrequencyKhz: number | null) {
  return maxFrequencyKhz !== null && maxFrequencyKhz < SLOW_DEVICE_BELOW_KHZ
}

export function sevenTvPauseMs(value: SevenTvPause): number | null {
  return value === 'never' ? null : Number(value) * 60_000
}

export function followSystem(value: SystemToggle, system: boolean) {
  return value === 'system' ? system : value === 'on'
}

export function resolvePerformance(
  config: PerformanceConfig,
  system: SystemPerformanceState,
): EffectivePerformance {
  const batterySaver = followSystem(config.batterySaver, system.powerSave)
  const smallEmotes =
    config.emoteQuality === 'system' ? system.dataSaver : config.emoteQuality === 'low'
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
