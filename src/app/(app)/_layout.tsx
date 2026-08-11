import { Slot } from 'expo-router'

import { AppChrome } from '@/components/chrome/app-chrome'

export default function AppLayout() {
  return (
    <AppChrome>
      <Slot />
    </AppChrome>
  )
}
