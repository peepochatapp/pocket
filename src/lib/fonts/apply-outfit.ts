import { Text, TextInput, StyleSheet } from 'react-native'

import { FontFamily } from '@/constants/fonts'

type Styleable = {
  defaultProps?: {
    style?: unknown
  } | null
}

export function applyOutfitDefaults() {
  const base = StyleSheet.create({
    text: { fontFamily: FontFamily.regular },
  }).text

  const textComponent = Text as unknown as Styleable
  const inputComponent = TextInput as unknown as Styleable

  textComponent.defaultProps = textComponent.defaultProps ?? {}
  textComponent.defaultProps.style = [base, textComponent.defaultProps.style]

  inputComponent.defaultProps = inputComponent.defaultProps ?? {}
  inputComponent.defaultProps.style = [base, inputComponent.defaultProps.style]
}
