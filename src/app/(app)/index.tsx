import { startTransition, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { ChatPane } from '@/components/chat/chat-pane'
import { usePeepochat } from '@/context/peepochat-context'
import { useSplitView } from '@/hooks/use-split-view'
import { useTheme } from '@/hooks/use-theme'

type Slots = readonly (string | null)[]

const NO_CHANNEL = ['']

/** Keeps each channel in the pane it already has, so folding or unfolding doesn't reset it. */
function assignSlots(slots: Slots, logins: readonly string[]): Slots {
  const next: (string | null)[] = slots.map((login) =>
    login !== null && logins.includes(login) ? login : null,
  )
  for (const login of logins) {
    if (next.includes(login)) continue
    const mounted = next.findIndex((entry, index) => entry === null && slots[index] !== null)
    next[mounted === -1 ? next.indexOf(null) : mounted] = login
  }
  return next.every((login, index) => login === slots[index]) ? slots : next
}

export default function ChatScreen() {
  const colors = useTheme()
  const { activeChannelLogin, account, setActiveChannel } = usePeepochat()
  const { visibleLogins } = useSplitView()
  const logins = visibleLogins.length > 0 ? visibleLogins : NO_CHANNEL
  const [savedSlots, setSavedSlots] = useState<Slots>([null, null])
  const slots = assignSlots(savedSlots, logins)
  if (slots !== savedSlots) setSavedSlots(slots)

  return (
    <View style={styles.root}>
      {logins.map((login, index) => {
        // A swipe can start with this touch, so the focus change mustn't hold it up.
        const focus = () => startTransition(() => setActiveChannel(login))
        return (
          <View
            key={slots.indexOf(login)}
            style={[
              styles.pane,
              index > 0 && [styles.divided, { borderLeftColor: colors.divider }],
            ]}
            onTouchStartCapture={logins.length > 1 ? focus : undefined}
          >
            <ChatPane
              channelLogin={login}
              canSend={Boolean(account?.accessToken)}
              focused={login === activeChannelLogin}
              split={logins.length > 1}
              onFocus={focus}
            />
          </View>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    flexDirection: 'row',
  },
  pane: {
    flex: 1,
    overflow: 'hidden',
  },
  divided: {
    borderLeftWidth: 1,
  },
})
