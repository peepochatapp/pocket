import { useSyncExternalStore } from 'react'

import { normalizeChannelLogin } from '@/lib/twitch/twitch-channel'

let watched: string | null = null
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getWatched() {
  return watched
}

export function watchStream(login: string) {
  const next = normalizeChannelLogin(login)
  if (!next || next === watched) return
  watched = next
  emit()
}

export function closeStream() {
  if (watched === null) return
  watched = null
  emit()
}

export function useWatchedStream() {
  return useSyncExternalStore(subscribe, getWatched)
}
