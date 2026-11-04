import { useSyncExternalStore } from 'react'
import { AccessibilityInfo } from 'react-native'

import type { IconName } from '@/components/ui/icon'

/** A short message about something that just happened, optionally with a way to undo it. */
export type Snackbar = {
  id: number
  message: string
  icon?: IconName
  action?: { label: string; onPress: () => void }
  /** How long it stays up, in ms. */
  duration: number
}

type ShowOptions = Omit<Snackbar, 'id' | 'duration'> & { duration?: number }

const SHORT_MS = 3_000
/** Long enough to read the message and reach the button. */
const WITH_ACTION_MS = 5_000

let current: Snackbar | null = null
let nextId = 1
let timer: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

/** Shows a snackbar, replacing any that's up. Returns its id. */
export function showSnackbar(options: ShowOptions): number {
  const id = nextId++
  current = {
    ...options,
    id,
    duration: options.duration ?? (options.action ? WITH_ACTION_MS : SHORT_MS),
  }
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => dismissSnackbar(id), current.duration)
  AccessibilityInfo.announceForAccessibility(options.message)
  emit()
  return id
}

/** Hides the snackbar, or only the one with `id` if that's still the one showing. */
export function dismissSnackbar(id?: number) {
  if (!current || (id !== undefined && current.id !== id)) return
  current = null
  if (timer) clearTimeout(timer)
  timer = null
  emit()
}

/** Shows "<message>" with an Undo button that runs `undo`. */
export function showUndoSnackbar(message: string, undo: () => void, icon?: IconName) {
  return showSnackbar({ message, icon, action: { label: 'Undo', onPress: undo } })
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useSnackbar(): Snackbar | null {
  return useSyncExternalStore(subscribe, () => current)
}
