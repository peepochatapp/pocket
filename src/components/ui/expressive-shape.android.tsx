import { Box } from '@expo/ui/jetpack-compose'
import { background, clip, fillMaxSize, Shapes } from '@expo/ui/jetpack-compose/modifiers'
import { useMemo } from 'react'
import { StyleSheet, View } from 'react-native'

import { MaterialHost } from '@/components/ui/material-host'

import type { ExpressiveShapeName, ExpressiveShapeProps } from './expressive-shape'

export type { ExpressiveShapeName, ExpressiveShapeProps }

const SHAPES = {
  cookie9: Shapes.Material.Cookie9Sided,
  cookie12: Shapes.Material.Cookie12Sided,
  clover: Shapes.Material.Clover4Leaf,
  softBurst: Shapes.Material.SoftBurst,
  sunny: Shapes.Material.Sunny,
} satisfies Record<ExpressiveShapeName, unknown>

export function ExpressiveShape({ shape, size, color, children }: ExpressiveShapeProps) {
  const modifiers = useMemo(
    () => [fillMaxSize(), clip(SHAPES[shape]), background(color)],
    [color, shape],
  )
  return (
    <View style={[styles.root, { width: size, height: size }]}>
      <View
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
      >
        <MaterialHost style={StyleSheet.absoluteFill}>
          <Box modifiers={modifiers} />
        </MaterialHost>
      </View>
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  root: {
    alignItems: 'center',
    justifyContent: 'center',
  },
})
