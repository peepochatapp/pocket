import { useCallback } from 'react'

import { usePeepochat } from '@/context/peepochat-context'
import { showUndoSnackbar } from '@/lib/ui/snackbar'

/** Removes a channel and offers to undo it, putting it back where it was. */
export function useRemoveChannel() {
  const { channels, activeChannelLogin, removeChannel, restoreChannel } = usePeepochat()
  return useCallback(
    (login: string) => {
      const index = channels.findIndex((channel) => channel.login === login)
      const channel = channels[index]
      if (!channel) return
      const wasActive = activeChannelLogin === login
      removeChannel(login)
      showUndoSnackbar(
        `Removed ${channel.displayName || login}`,
        () => restoreChannel(channel, index, wasActive),
        'delete'
      )
    },
    [activeChannelLogin, channels, removeChannel, restoreChannel]
  )
}
