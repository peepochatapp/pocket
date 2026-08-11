import { useNavigation } from 'expo-router'
import { useLayoutEffect, useMemo } from 'react'

import {
  ChannelHeaderAvatar,
  ChannelHeaderTitle,
} from '@/components/chat/channel-header'
import { ChatPane } from '@/components/chat/chat-pane'
import { usePeepochat } from '@/context/peepochat-context'
import { useTwitchChat } from '@/hooks/twitch/use-twitch-chat'

export default function ChatScreen() {
  const navigation = useNavigation()
  const { channels, activeChannelLogin } = usePeepochat()
  const { items, sendMessage } = useTwitchChat()

  const activeChannel = useMemo(
    () =>
      channels.find((channel) => channel.login === activeChannelLogin) ?? null,
    [activeChannelLogin, channels]
  )

  const title = activeChannel
    ? activeChannel.displayName || activeChannel.login
    : 'Peepochat Pocket'

  useLayoutEffect(() => {
    navigation.setOptions({
      headerTitleAlign: 'center',
      headerTitle: () => <ChannelHeaderTitle title={title} />,
      headerLeft: () => <ChannelHeaderAvatar channel={activeChannel} />,
      headerLeftContainerStyle: {
        paddingLeft: 8,
      },
    })
  }, [activeChannel, navigation, title])

  return (
    <ChatPane
      channelLogin={activeChannelLogin}
      items={items}
      onSend={sendMessage}
    />
  )
}
