import { Drawer } from 'expo-router/drawer'

import { ChannelDrawerContent } from '@/components/sidebar/channel-drawer-content'
import { Fonts } from '@/constants/theme'
import { useTwitchAuth } from '@/hooks/twitch/use-twitch-auth'
import { useTheme } from '@/hooks/use-theme'

export default function AppLayout() {
  const colors = useTheme()
  const { signOut } = useTwitchAuth()

  return (
    <Drawer
      drawerContent={(props) => (
        <ChannelDrawerContent
          onClose={() => props.navigation.closeDrawer()}
          onSignOut={() => {
            props.navigation.closeDrawer()
            void signOut()
          }}
        />
      )}
      screenOptions={{
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerTitleStyle: { fontFamily: Fonts.bold },
        drawerStyle: {
          backgroundColor: colors.sidebar,
          width: 304,
        },
        drawerType: 'front',
        overlayColor: 'rgba(0,0,0,0.35)',
      }}>
      <Drawer.Screen
        name="index"
        options={{
          title: 'Chat',
          drawerLabel: 'Chat',
          headerShown: true,
          headerTitleAlign: 'center',
        }}
      />
    </Drawer>
  )
}
