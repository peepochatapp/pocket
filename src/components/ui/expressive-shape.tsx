import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'

export type ExpressiveShapeName = 'cookie9' | 'cookie12' | 'clover' | 'softBurst' | 'sunny'

export type ExpressiveShapeProps = {
  shape: ExpressiveShapeName
  size: number
  color: string
  children?: ReactNode
}

export function ExpressiveShape({ size, color, children }: ExpressiveShapeProps) {
  return (
    <View
      style={[
        styles.shape,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: color },
      ]}
    >
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  shape: {
    alignItems: 'center',
    justifyContent: 'center',
  },
})
