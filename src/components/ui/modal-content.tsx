import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'

import { usePictureInPicture } from '@/lib/player/stream-window'

export function ModalContent({ children }: { children: ReactNode }) {
  const pictureInPicture = usePictureInPicture()
  return (
    <View
      style={[StyleSheet.absoluteFill, pictureInPicture && styles.hidden]}
      pointerEvents="box-none"
    >
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  hidden: {
    opacity: 0,
  },
})
