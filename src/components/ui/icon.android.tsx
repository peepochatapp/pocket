import symbolFont from 'expo-symbols/androidWeights/regular'
import { useFonts } from 'expo-font'
import { StyleSheet, Text, View } from 'react-native'

import { ICONS, type IconName } from '@/components/ui/icon-names'

export type { IconName }

const CODEPOINTS: Record<(typeof ICONS)[IconName]['android'], number> = {
  account_box: 0xe851,
  account_circle: 0xe853,
  add: 0xe145,
  add_comment: 0xe266,
  add_moderator: 0xe97d,
  alternate_email: 0xe0e6,
  animation: 0xe71c,
  arrow_back: 0xe5c4,
  arrow_downward: 0xe5db,
  battery_charging_full: 0xe1a3,
  battery_saver: 0xefde,
  block: 0xe14b,
  campaign: 0xef49,
  chat: 0xe0b7,
  check: 0xe5ca,
  chevron_right: 0xe5cc,
  close: 0xe5cd,
  content_copy: 0xe14d,
  dark_mode: 0xe51c,
  database: 0xf20e,
  delete: 0xe872,
  diamond: 0xead5,
  done_all: 0xe877,
  download: 0xf090,
  edit: 0xe3c9,
  expand_less: 0xe5ce,
  filter_list: 0xe152,
  flag: 0xe153,
  format_list_bulleted: 0xe241,
  group: 0xe7ef,
  history: 0xe889,
  image: 0xe3f4,
  info: 0xe88e,
  light_mode: 0xe518,
  link: 0xe157,
  logout: 0xe9ba,
  menu: 0xe5d2,
  more_horiz: 0xe5d3,
  notifications: 0xe7f4,
  notifications_active: 0xe7f7,
  notifications_off: 0xe7f6,
  open_in_new: 0xe89e,
  palette: 0xe40a,
  pause_circle: 0xe1a2,
  person_add: 0xe7fe,
  person_off: 0xe510,
  play_circle: 0xe1c4,
  power: 0xe63c,
  receipt_long: 0xef6e,
  redeem: 0xe8b1,
  remove_moderator: 0xe9d4,
  reply: 0xe15e,
  restore: 0xe8b3,
  schedule: 0xe8b5,
  search: 0xe8b6,
  send: 0xe163,
  sensors: 0xe51e,
  sentiment_satisfied: 0xe813,
  settings: 0xe8b8,
  settings_backup_restore: 0xe8ba,
  share: 0xe80d,
  shield: 0xe9e0,
  smartphone: 0xe32c,
  sort_by_alpha: 0xe053,
  speed: 0xe9e4,
  star: 0xe838,
  swords: 0xf889,
  sync: 0xe627,
  tag: 0xe9ef,
  timer: 0xe425,
  undo: 0xe166,
  ungroup: 0xf731,
  verified_user: 0xe8e8,
  view_column_2: 0xf847,
  wifi_off: 0xe648,
}

// SymbolView draws a glyph that follows the system font size inside a box that
// doesn't, so its icons end up off-center at any font size but the default.
export function Icon({ name, size = 20, color }: { name: IconName; size?: number; color: string }) {
  const [loaded] = useFonts({ [symbolFont.name]: symbolFont.font })
  return (
    <View collapsable={false} style={[styles.box, { width: size, height: size }]}>
      {loaded ? (
        <Text
          aria-hidden
          allowFontScaling={false}
          style={{ fontFamily: symbolFont.name, fontSize: size, lineHeight: size, color }}
        >
          {String.fromCodePoint(CODEPOINTS[ICONS[name].android])}
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  box: {
    alignItems: 'center',
    justifyContent: 'center',
  },
})
