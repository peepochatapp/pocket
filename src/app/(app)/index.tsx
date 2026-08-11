import { ChatPane } from '@/components/chat/chat-pane'
import { usePeepochat } from '@/context/peepochat-context'
import { useTwitchChat } from '@/hooks/twitch/use-twitch-chat'

export default function ChatScreen() {
  const { activeChannelLogin } = usePeepochat()
  const { items, sendMessage } = useTwitchChat()

  return (
    <ChatPane
      channelLogin={activeChannelLogin}
      items={items}
      onSend={sendMessage}
    />
  )
}
