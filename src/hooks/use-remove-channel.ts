import { useCallback } from 'react'

import { usePeepochat } from '@/context/peepochat-context'
import { findSplit } from '@/lib/peepochat/splits'
import { showUndoSnackbar } from '@/lib/ui/snackbar'

export function useRemoveChannel() {
  const { channels, splits, activeChannelLogin, removeChannel, restoreChannel } = usePeepochat()
  return useCallback(
    (login: string) => {
      const index = channels.findIndex((channel) => channel.login === login)
      const channel = channels[index]
      if (!channel) return
      const split = findSplit(splits, login)
      const wasActive = activeChannelLogin === login
      removeChannel(login)
      showUndoSnackbar(
        `Removed ${channel.displayName || login}`,
        () => restoreChannel(channel, index, wasActive, split),
        'delete',
      )
    },
    [activeChannelLogin, channels, removeChannel, restoreChannel, splits],
  )
}
