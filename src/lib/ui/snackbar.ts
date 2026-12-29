import { useEffect, useState, useSyncExternalStore } from 'react'
import { AccessibilityInfo } from 'react-native'

import type { IconName } from '@/components/ui/icon'

export type Snackbar = {
  id: number
  message: string
  icon?: IconName
  action?: { label: string; onPress: () => void }
  duration: number
}

type ShowOptions = Omit<Snackbar, 'id' | 'duration'> & { duration?: number }

const SHORT_MS = 3_000
const WITH_ACTION_MS = 5_000

let current: Snackbar | null = null
let nextId = 1
let timer: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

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

export function dismissSnackbar(id?: number) {
  if (!current || (id !== undefined && current.id !== id)) return
  current = null
  if (timer) clearTimeout(timer)
  timer = null
  emit()
}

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

let slots: number[] = []
let nextSlot = 1
const slotListeners = new Set<() => void>()

function subscribeSlots(listener: () => void) {
  slotListeners.add(listener)
  return () => {
    slotListeners.delete(listener)
  }
}

function setSlots(next: number[]) {
  slots = next
  for (const listener of slotListeners) listener()
}

export function useFrontSnackbarSlot(behind: boolean): boolean {
  const [id] = useState(() => nextSlot++)
  useEffect(() => {
    setSlots(behind ? [id, ...slots] : [...slots, id])
    return () => setSlots(slots.filter((slot) => slot !== id))
  }, [behind, id])
  return useSyncExternalStore(subscribeSlots, () => slots[slots.length - 1] === id)
}
