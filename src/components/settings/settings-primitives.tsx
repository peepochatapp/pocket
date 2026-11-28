import { Image } from 'expo-image'
import { Children, isValidElement, useState, type ReactNode } from 'react'
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
} from 'react-native'
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { ConnectedButtonGroup, type ButtonGroupOption } from '@/components/ui/button-group'
import { CONNECTED_GAP, connectedCorners } from '@/components/ui/connected-shape'
import { Icon, type IconName } from '@/components/ui/icon'
import { Sheet, SheetScrollable } from '@/components/ui/sheet'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { Fonts, Radius, Shape, Spacing } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'
import { selectionHaptic, toggleHaptic } from '@/lib/ui/haptics'

export const PAGE_PADDING = Spacing.three
export const PAGE_MAX_WIDTH = 720
const ROW_PADDING_X = 18
const ROW_MIN_HEIGHT = 56

export function SettingsPage({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets()
  return (
    <KeyboardAwareScrollView
      bottomOffset={Spacing.four}
      contentContainerStyle={[styles.page, { paddingBottom: Spacing.four + insets.bottom }]}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </KeyboardAwareScrollView>
  )
}

export function SettingsSection({
  title,
  description,
  soon = false,
  children,
}: {
  title?: string
  description?: string
  soon?: boolean
  children: ReactNode
}) {
  const colors = useTheme()
  return (
    <View style={styles.section}>
      {title || description ? (
        <View style={styles.sectionHeader}>
          {title ? (
            <View style={styles.titleLine}>
              <Text
                style={[styles.sectionTitle, { color: colors.chatLink }]}
                accessibilityRole="header"
              >
                {title}
              </Text>
              {soon ? <SoonBadge /> : null}
            </View>
          ) : null}
          {description ? (
            <Text style={[styles.sectionDescription, { color: colors.textSecondary }]}>
              {description}
            </Text>
          ) : null}
        </View>
      ) : null}
      {children}
    </View>
  )
}

export function SettingsGroup({ children }: { children: ReactNode }) {
  const colors = useTheme()
  const rows = Children.toArray(children).filter(isValidElement)
  return (
    <View style={styles.group}>
      {rows.map((row, index) => (
        <View
          key={row.key ?? index}
          style={[
            connectedCorners(index, rows.length),
            { backgroundColor: colors.backgroundElement },
          ]}
        >
          {row}
        </View>
      ))}
    </View>
  )
}

export function SoonBadge() {
  const colors = useTheme()
  return (
    <View
      style={[
        styles.soon,
        { borderColor: colors.cardBorder, backgroundColor: colors.backgroundSelected },
      ]}
    >
      <Text style={[styles.soonText, { color: colors.textSecondary }]}>Soon</Text>
    </View>
  )
}

type RowLabelProps = {
  title: string
  description?: string
  soon?: boolean
}

function RowLabel({ title, description, soon }: RowLabelProps) {
  const colors = useTheme()
  return (
    <View style={styles.rowText}>
      <View style={styles.titleLine}>
        <Text style={[styles.rowTitle, { color: colors.text }]}>{title}</Text>
        {soon ? <SoonBadge /> : null}
      </View>
      {description ? (
        <Text style={[styles.rowDescription, { color: colors.textSecondary }]}>{description}</Text>
      ) : null}
    </View>
  )
}

function RowIcon({ icon, image, color }: { icon?: IconName; image?: number; color: string }) {
  if (image) return <Image source={image} style={styles.rowImage} contentFit="contain" />
  if (icon) return <Icon name={icon} size={20} color={color} />
  return null
}

export function SettingsNavRow({
  icon,
  label,
  selected,
  onPress,
}: {
  icon: IconName
  label: string
  selected?: boolean
  onPress: () => void
}) {
  const colors = useTheme()
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={selected === undefined ? undefined : { selected }}
      android_ripple={{ color: colors.backgroundSelected }}
      style={({ pressed }) => [
        styles.navRow,
        selected
          ? { backgroundColor: colors.primaryContainer }
          : pressed && Platform.OS !== 'android' && { backgroundColor: colors.backgroundSelected },
      ]}
    >
      <View
        style={[
          styles.navIcon,
          { backgroundColor: selected ? colors.primary : colors.secondaryContainer },
        ]}
      >
        <Icon
          name={icon}
          size={20}
          color={selected ? colors.primaryForeground : colors.onSecondaryContainer}
        />
      </View>
      <Text
        style={[styles.navLabel, { color: selected ? colors.onPrimaryContainer : colors.text }]}
      >
        {label}
      </Text>
    </Pressable>
  )
}

export function SettingsSwitchRow({
  icon,
  image,
  value,
  onValueChange,
  disabled = false,
  ...label
}: RowLabelProps & {
  icon?: IconName
  image?: number
  value: boolean
  onValueChange: (value: boolean) => void
  disabled?: boolean
}) {
  const colors = useTheme()
  return (
    <Pressable
      onPress={() => {
        toggleHaptic(!value)
        onValueChange(!value)
      }}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      accessibilityLabel={label.title}
      android_ripple={{ color: colors.backgroundSelected }}
      style={[styles.row, disabled && styles.disabled]}
    >
      <RowIcon icon={icon} image={image} color={colors.textSecondary} />
      <RowLabel {...label} />
      <Switch value={value} disabled={disabled} />
    </Pressable>
  )
}

export type SelectOption<T extends string> = {
  value: T
  label: string
  description?: string
  labelStyle?: StyleProp<TextStyle>
}

export function SettingsSelectRow<T extends string>({
  icon,
  value,
  options,
  onChange,
  disabled = false,
  ...label
}: RowLabelProps & {
  icon?: IconName
  value: T
  options: readonly SelectOption<T>[]
  onChange: (value: T) => void
  disabled?: boolean
}) {
  const colors = useTheme()
  const [open, setOpen] = useState(false)
  const current = options.find((option) => option.value === value)
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        accessibilityHint={current ? `Currently ${current.label}` : undefined}
        android_ripple={{ color: colors.backgroundSelected }}
        style={[styles.row, disabled && styles.disabled]}
      >
        <RowIcon icon={icon} color={colors.textSecondary} />
        <View style={styles.rowText}>
          <View style={styles.titleLine}>
            <Text style={[styles.rowTitle, { color: colors.text }]}>{label.title}</Text>
            {label.soon ? <SoonBadge /> : null}
          </View>
          <Text style={[styles.rowValue, { color: colors.chatLink }]}>
            {current?.label ?? value}
          </Text>
          {label.description ? (
            <Text style={[styles.rowDescription, { color: colors.textSecondary }]}>
              {label.description}
            </Text>
          ) : null}
        </View>
      </Pressable>

      <Sheet visible={open} onClose={() => setOpen(false)}>
        <Text style={[styles.sheetTitle, { color: colors.text }]}>{label.title}</Text>
        <SheetScrollable>
          <ScrollView
            style={styles.sheetScroll}
            contentContainerStyle={styles.sheetList}
            bounces={false}
          >
            {options.map((option, index) => {
              const selected = option.value === value
              return (
                <Pressable
                  key={option.value}
                  onPress={() => {
                    setOpen(false)
                    if (selected) return
                    selectionHaptic()
                    onChange(option.value)
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  android_ripple={{ color: colors.backgroundSelected }}
                  style={({ pressed }) => [
                    styles.option,
                    connectedCorners(index, options.length),
                    {
                      backgroundColor: selected
                        ? colors.primaryContainer
                        : pressed && Platform.OS !== 'android'
                          ? colors.backgroundSelected
                          : colors.backgroundElement,
                    },
                  ]}
                >
                  <View style={styles.rowText}>
                    <Text
                      style={[
                        styles.rowTitle,
                        option.labelStyle,
                        { color: selected ? colors.onPrimaryContainer : colors.text },
                      ]}
                    >
                      {option.label}
                    </Text>
                    {option.description ? (
                      <Text style={[styles.rowDescription, { color: colors.textSecondary }]}>
                        {option.description}
                      </Text>
                    ) : null}
                  </View>
                  {selected ? (
                    <Icon name="check" size={20} color={colors.onPrimaryContainer} />
                  ) : null}
                </Pressable>
              )
            })}
          </ScrollView>
        </SheetScrollable>
      </Sheet>
    </>
  )
}

export type SegmentOption<T extends string> = ButtonGroupOption<T>

export function SettingsSegmented<T extends string>(props: {
  value: T
  options: readonly SegmentOption<T>[]
  onChange: (value: T) => void
  disabled?: boolean
}) {
  return <ConnectedButtonGroup {...props} />
}

export function SettingsSliderRow({
  value,
  min,
  max,
  step = 1,
  format = String,
  onChange,
  ...label
}: RowLabelProps & {
  value: number
  min: number
  max: number
  step?: number
  format?: (value: number) => string
  onChange: (value: number) => void
}) {
  const colors = useTheme()
  const [live, setLive] = useState<number | null>(null)
  return (
    <View style={styles.sliderRow}>
      <View style={styles.titleLine}>
        <RowLabel {...label} />
        <Text style={[styles.sliderValue, { color: colors.chatLink }]}>
          {format(live ?? value)}
        </Text>
      </View>
      <Slider
        value={value}
        min={min}
        max={max}
        step={step}
        accessibilityLabel={label.title}
        onChange={setLive}
        onCommit={(next) => {
          setLive(null)
          if (next !== value) onChange(next)
        }}
      />
    </View>
  )
}

export function SettingsButtonRow({
  icon,
  label,
  description,
  onPress,
  destructive = false,
  disabled = false,
  busy = false,
  trailing,
}: {
  icon?: IconName
  label: string
  description?: string
  onPress: () => void
  destructive?: boolean
  disabled?: boolean
  busy?: boolean
  trailing?: ReactNode
}) {
  const colors = useTheme()
  const color = destructive ? colors.destructive : colors.text
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled, busy }}
      android_ripple={{ color: colors.backgroundSelected }}
      style={[styles.row, disabled && styles.disabled]}
    >
      {icon ? <Icon name={icon} size={20} color={color} /> : null}
      <View style={styles.rowText}>
        <Text style={[styles.rowTitle, { color }]}>{label}</Text>
        {description ? (
          <Text style={[styles.rowDescription, { color: colors.textSecondary }]}>
            {description}
          </Text>
        ) : null}
      </View>
      {trailing}
    </Pressable>
  )
}

export function SettingsNote({ children }: { children: ReactNode }) {
  const colors = useTheme()
  return <Text style={[styles.note, { color: colors.textSecondary }]}>{children}</Text>
}

export const settingsStyles = StyleSheet.create({
  input: {
    flex: 1,
    minWidth: 0,
    height: 44,
    borderRadius: Shape.medium,
    paddingHorizontal: Spacing.three,
    fontSize: 15,
    fontFamily: Fonts.regular,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: ROW_PADDING_X - 4,
    paddingVertical: Spacing.three - 4,
  },
  iconButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  error: {
    paddingHorizontal: ROW_PADDING_X,
    paddingBottom: Spacing.three - 4,
    marginTop: -Spacing.one,
    fontSize: 13,
    fontFamily: Fonts.regular,
  },
})

const styles = StyleSheet.create({
  page: {
    width: '100%',
    maxWidth: PAGE_MAX_WIDTH,
    alignSelf: 'center',
    padding: PAGE_PADDING,
    paddingTop: Spacing.four,
    gap: Spacing.four,
  },
  section: {
    gap: Spacing.two + 2,
  },
  sectionHeader: {
    gap: 2,
    paddingHorizontal: Spacing.three,
  },
  sectionTitle: {
    fontSize: 14,
    letterSpacing: 0.1,
    fontFamily: Fonts.semiBold,
  },
  sectionDescription: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: Fonts.regular,
  },
  group: {
    gap: CONNECTED_GAP,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    minHeight: 66,
    paddingLeft: Spacing.three - 2,
    paddingRight: ROW_PADDING_X,
  },
  navIcon: {
    width: 40,
    height: 40,
    borderRadius: Shape.medium,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navLabel: {
    flex: 1,
    fontSize: 16,
    fontFamily: Fonts.medium,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three - 2,
    minHeight: ROW_MIN_HEIGHT,
    paddingHorizontal: ROW_PADDING_X,
    paddingVertical: Spacing.three - 4,
  },
  rowImage: {
    width: 20,
    height: 20,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  titleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  rowTitle: {
    flexShrink: 1,
    fontSize: 15,
    fontFamily: Fonts.medium,
  },
  rowValue: {
    fontSize: 13,
    fontFamily: Fonts.medium,
  },
  rowDescription: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: Fonts.regular,
  },
  disabled: {
    opacity: 0.45,
  },
  soon: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: Radius.sm,
    borderWidth: 1,
  },
  soonText: {
    fontSize: 11,
    fontFamily: Fonts.semiBold,
  },
  sheetTitle: {
    fontSize: 17,
    fontFamily: Fonts.semiBold,
    paddingHorizontal: Spacing.four - 4,
    paddingBottom: Spacing.two,
  },
  sheetScroll: {
    flexShrink: 1,
  },
  sheetList: {
    paddingHorizontal: Spacing.three,
    gap: CONNECTED_GAP,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    minHeight: 56,
    paddingHorizontal: ROW_PADDING_X,
    paddingVertical: Spacing.two,
  },
  sliderRow: {
    paddingHorizontal: ROW_PADDING_X,
    paddingTop: Spacing.three - 2,
    paddingBottom: Spacing.one,
  },
  sliderValue: {
    fontSize: 15,
    fontFamily: Fonts.semiBold,
    fontVariant: ['tabular-nums'],
  },
  note: {
    paddingHorizontal: ROW_PADDING_X,
    paddingVertical: Spacing.three - 2,
    fontSize: 14,
    lineHeight: 19,
    fontFamily: Fonts.regular,
  },
})
