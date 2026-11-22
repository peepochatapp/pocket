import { useSyncExternalStore } from 'react'

import { StreamWindow } from '../../../modules/stream-window'

let pictureInPicture = StreamWindow?.isInPictureInPicture() ?? false
const listeners = new Set<() => void>()
const dismissListeners = new Set<() => void>()

StreamWindow?.addListener('onPictureInPictureChange', ({ active, dismissed }) => {
  if (active !== pictureInPicture) {
    pictureInPicture = active
    for (const listener of listeners) listener()
  }
  if (dismissed) for (const listener of dismissListeners) listener()
})

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getPictureInPicture() {
  return pictureInPicture
}

export function usePictureInPicture() {
  return useSyncExternalStore(subscribe, getPictureInPicture)
}

export function onPictureInPictureDismissed(listener: () => void) {
  dismissListeners.add(listener)
  return () => {
    dismissListeners.delete(listener)
  }
}

export function onWindowVisibilityChange(listener: (visible: boolean) => void) {
  const subscription = StreamWindow?.addListener('onVisibilityChange', ({ visible }) =>
    listener(visible),
  )
  return () => subscription?.remove()
}

export function isPictureInPictureSupported() {
  try {
    return StreamWindow?.isPictureInPictureSupported() ?? false
  } catch {
    return false
  }
}

export async function enterPictureInPicture() {
  try {
    return (await StreamWindow?.enterPictureInPicture()) ?? false
  } catch {
    return false
  }
}

export function configurePictureInPicture(enabled: boolean, autoEnter: boolean) {
  StreamWindow?.configurePictureInPicture({
    enabled,
    autoEnter: enabled && autoEnter,
    aspectWidth: 16,
    aspectHeight: 9,
  }).catch(() => {})
}

export function setWindowFullscreen(enabled: boolean) {
  StreamWindow?.setFullscreen(enabled).catch(() => {})
}
