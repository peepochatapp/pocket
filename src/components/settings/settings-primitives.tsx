import { Image } from 'expo-image'
import { Children, Fragment, isValidElement, useState, type ReactNode } from 'react'
import { Pressable, ScrollView, StyleSheet, Switch, Text, View, type StyleProp, type TextStyle } from 'react-native'
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Slider } from '@/components/ui/slider'
import { Icon, type IconName } from '@/components/ui/icon'
import { Sheet, SheetScrollable } from '@/components/ui/sheet'
import { SlidingIndicator } from '@/components/ui/sliding-indicator'
import { Fonts, Radius, Spacing } from '@/constants/theme'
import { useTheme } from '@/hooks/use-theme'

export const PAGE_PADDING = Spacing.three
const ROW_PADDING_X = 18
const ROW_MIN_HEIGHT = 56
/** Padding around, and gap between, a segmented picker's options. */
const SEGMENT_INSET = 4

/** Scrollable page body that keeps focused inputs above the keyboard. */
export function SettingsPage({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets()
  return (
    <KeyboardAwareScrollView
      bottomOffset={Spacing.four}
      contentContainerStyle={[styles.page, { paddingBottom: Spacing.four + insets.bottom }]}
      keyboardShouldPersistTaps="handled">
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
  /** Everything in the section is a placeholder for now. */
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
              <Text style={[styles.sectionTitle, { color: colors.text }]}>{title}</Text>
              {soon ? <SoonBadge /> : null}
            </View>
          ) : null}
          {description ? (
            <Text style={[styles.sectionDescription, { color: colors.textSecondary }]}>{description}</Text>
          ) : null}
        </View>
      ) : null}
      {children}
    </View>
  )
}

/** A rounded card with hairlines between its rows. */
export function SettingsGroup({ children }: { children: ReactNode }) {
  const colors = useTheme()
  const rows = Children.toArray(children).filter(isValidElement)
  return (
    <View style={[styles.group, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
      {rows.map((row, index) => (
        <Fragment key={row.key ?? index}>
          {index > 0 ? <View style={[styles.divider, { backgroundColor: colors.cardBorder }]} /> : null}
          {row}
        </Fragment>
      ))}
    </View>
  )
}

/** Marks a setting that's saved but doesn't do anything yet. */
export function SoonBadge() {
  const colors = useTheme()
  return (
    <View style={[styles.soon, { borderColor: colors.cardBorder, backgroundColor: colors.backgroundSelected }]}>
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

/** `image` is a bundled asset, e.g. a provider logo. */
function RowIcon({ icon, image, color }: { icon?: IconName; image?: number; color: string }) {
  if (image) return <Image source={image} style={styles.rowImage} contentFit="contain" />
  if (icon) return <Icon name={icon} size={20} color={color} />
  return null
}

/** Opens a sub-page. Matches the mockup's root list. */
export function SettingsNavRow({
  icon,
  label,
  onPress,
}: {
  icon: IconName
  label: string
  onPress: () => void
}) {
  const colors = useTheme()
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      android_ripple={{ color: colors.backgroundSelected }}
      style={({ pressed }) => [styles.navRow, pressed && { backgroundColor: colors.backgroundElement }]}>
      <Icon name={icon} size={22} color={colors.text} />
      <Text style={[styles.navLabel, { color: colors.text }]}>{label}</Text>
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
      onPress={() => onValueChange(!value)}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      accessibilityLabel={label.title}
      android_ripple={{ color: colors.backgroundSelected }}
      style={[styles.row, disabled && styles.disabled]}>
      <RowIcon icon={icon} image={image} color={colors.textSecondary} />
      <RowLabel {...label} />
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: colors.backgroundSelected, true: colors.primary }}
        thumbColor={value ? colors.primaryForeground : colors.textSecondary}
        importantForAccessibility="no"
      />
    </Pressable>
  )
}

export type SelectOption<T extends string> = {
  value: T
  label: string
  description?: string
  /** E.g. drawing a font's name in that font. */
  labelStyle?: StyleProp<TextStyle>
}

/** Shows the current choice; tapping opens a sheet of options. */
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
        style={[styles.row, disabled && styles.disabled]}>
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
            <Text style={[styles.rowDescription, { color: colors.textSecondary }]}>{label.description}</Text>
          ) : null}
        </View>
        <Icon name="chevronRight" size={18} color={colors.textSecondary} />
      </Pressable>

      <Sheet visible={open} onClose={() => setOpen(false)}>
        <Text style={[styles.sheetTitle, { color: colors.text }]}>{label.title}</Text>
        <SheetScrollable>
          <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.sheetList} bounces={false}>
            {options.map((option) => {
              const selected = option.value === value
              return (
                <Pressable
                  key={option.value}
                  onPress={() => {
                    setOpen(false)
                    if (!selected) onChange(option.value)
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  android_ripple={{ color: colors.backgroundSelected }}
                  style={({ pressed }) => [styles.option, pressed && { backgroundColor: colors.backgroundElement }]}>
                  <View style={styles.rowText}>
                    <Text style={[styles.rowTitle, option.labelStyle, { color: colors.text }]}>{option.label}</Text>
                    {option.description ? (
                      <Text style={[styles.rowDescription, { color: colors.textSecondary }]}>
                        {option.description}
                      </Text>
                    ) : null}
                  </View>
                  {selected ? <Icon name="check" size={20} color={colors.text} /> : null}
                </Pressable>
              )
            })}
          </ScrollView>
        </SheetScrollable>
      </Sheet>
    </>
  )
}

export type SegmentOption<T extends string> = { value: T; label: string; icon?: IconName }

/** A row of mutually exclusive buttons, for short option lists. */
export function SettingsSegmented<T extends string>({
  value,
  options,
  onChange,
  disabled = false,
}: {
  value: T
  options: readonly SegmentOption<T>[]
  onChange: (value: T) => void
  disabled?: boolean
}) {
  const colors = useTheme()
  return (
    <View
      accessibilityRole="radiogroup"
      style={[
        styles.segmented,
        { backgroundColor: colors.card, borderColor: colors.cardBorder },
        disabled && styles.disabled,
      ]}>
      <SlidingIndicator
        count={options.length}
        index={options.findIndex((option) => option.value === value)}
        padding={SEGMENT_INSET}
        gap={SEGMENT_INSET}
        radius={Radius.md}
        color={colors.primary}
      />
      {options.map((option) => {
        const selected = option.value === value
        const color = selected ? colors.primaryForeground : colors.textSecondary
        return (
          <Pressable
            key={option.value}
            disabled={disabled}
            onPress={() => {
              if (!selected) onChange(option.value)
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled }}
            accessibilityLabel={option.label}
            style={styles.segment}>
            {option.icon ? <Icon name={option.icon} size={20} color={color} /> : null}
            <Text style={[styles.segmentLabel, { color }]} numberOfLines={1}>
              {option.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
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
        <Text style={[styles.sliderValue, { color: colors.text }]}>{format(live ?? value)}</Text>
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

/** A tappable action, like "Export backup". */
export function SettingsButtonRow({
  icon,
  label,
  description,
  onPress,
  destructive = false,
  disabled = false,
  trailing,
}: {
  icon?: IconName
  label: string
  description?: string
  onPress: () => void
  destructive?: boolean
  disabled?: boolean
  trailing?: ReactNode
}) {
  const colors = useTheme()
  const color = destructive ? colors.destructive : colors.text
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      android_ripple={{ color: colors.backgroundSelected }}
      style={[styles.row, disabled && styles.disabled]}>
      {icon ? <Icon name={icon} size={20} color={color} /> : null}
      <View style={styles.rowText}>
        <Text style={[styles.rowTitle, { color }]}>{label}</Text>
        {description ? (
          <Text style={[styles.rowDescription, { color: colors.textSecondary }]}>{description}</Text>
        ) : null}
      </View>
      {trailing}
    </Pressable>
  )
}

/** Plain text inside a group, e.g. an empty state. */
export function SettingsNote({ children }: { children: ReactNode }) {
  const colors = useTheme()
  return <Text style={[styles.note, { color: colors.textSecondary }]}>{children}</Text>
}

export const settingsStyles = StyleSheet.create({
  input: {
    flex: 1,
    minWidth: 0,
    height: 42,
    borderRadius: Radius.md,
    borderWidth: 1,
    paddingHorizontal: Spacing.three - 4,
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
  smallButton: {
    height: 42,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallButtonText: {
    fontSize: 15,
    fontFamily: Fonts.semiBold,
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
    padding: PAGE_PADDING,
    paddingTop: Spacing.four,
    gap: Spacing.four,
  },
  section: {
    gap: Spacing.two + 2,
  },
  sectionHeader: {
    gap: 2,
    paddingHorizontal: Spacing.one,
  },
  sectionTitle: {
    fontSize: 15,
    fontFamily: Fonts.semiBold,
  },
  sectionDescription: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: Fonts.regular,
  },
  group: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three + 2,
    minHeight: 66,
    paddingHorizontal: ROW_PADDING_X,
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
    paddingHorizontal: Spacing.two,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    minHeight: 52,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Radius.md,
  },
  segmented: {
    flexDirection: 'row',
    padding: SEGMENT_INSET,
    gap: SEGMENT_INSET,
    borderRadius: Radius.lg,
    borderWidth: 1,
  },
  segment: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.one,
    borderRadius: Radius.md,
  },
  segmentLabel: {
    fontSize: 14,
    fontFamily: Fonts.medium,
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
