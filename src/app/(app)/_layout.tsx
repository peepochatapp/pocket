import { Slot } from 'expo-router'

import { ChatDisplayProvider } from '@/components/chat/chat-display'
import { AppChrome } from '@/components/chrome/app-chrome'

export default function AppLayout() {
  return (
    <ChatDisplayProvider>
      <AppChrome>
        <Slot />
      </AppChrome>
    </ChatDisplayProvider>
  )
}
