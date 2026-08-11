import { useState } from 'react'
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Fonts, Radius, Spacing } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'

type Props = {
  channelLogin: string
  disabled?: boolean
  onSend: (text: string) => boolean
}

export function ChatComposer({ channelLogin, disabled, onSend }: Props) {
  const colors = useTheme()
  const insets = useSafeAreaInsets()
  const [text, setText] = useState('')

  const canSend = text.trim().length > 0 && !disabled && Boolean(channelLogin)

  const submit = () => {
    if (!canSend) return
    const sent = onSend(text)
    if (sent) {
      setText('')
    }
  }

  return (
    <View
      style={[
        styles.wrap,
        {
          borderTopColor: colors.border,
          backgroundColor: colors.background,
          paddingBottom: Math.max(insets.bottom, Spacing.two),
        },
      ]}>
      <TextInput
        value={text}
        onChangeText={setText}
        placeholder={
          channelLogin
            ? `Send a message to #${channelLogin}`
            : 'Join a channel to chat'
        }
        placeholderTextColor={colors.textSecondary}
        editable={!disabled && Boolean(channelLogin)}
        style={[
          styles.input,
          {
            color: colors.text,
            backgroundColor: colors.backgroundElement,
            borderColor: colors.border,
          },
        ]}
        returnKeyType="send"
        onSubmitEditing={submit}
        blurOnSubmit={false}
      />
      <Pressable
        onPress={submit}
        disabled={!canSend}
        style={({ pressed }) => [
          styles.send,
          {
            backgroundColor: canSend ? colors.primary : colors.backgroundSelected,
            opacity: pressed && canSend ? 0.85 : 1,
          },
        ]}>
        <Text
          style={[
            styles.sendLabel,
            { color: canSend ? colors.primaryForeground : colors.textSecondary },
          ]}>
          Send
        </Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    minHeight: 42,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 15,
    fontFamily: Fonts.regular,
  },
  send: {
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
  },
  sendLabel: {
    fontFamily: Fonts.bold,
    fontSize: 14,
  },
})
