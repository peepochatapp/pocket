import { ChatPane } from '@/components/chat/chat-pane'
import { usePeepochat } from '@/context/peepochat-context'

export default function ChatScreen() {
  const { activeChannelLogin, account } = usePeepochat()
  return <ChatPane channelLogin={activeChannelLogin} canSend={Boolean(account?.accessToken)} />
}
