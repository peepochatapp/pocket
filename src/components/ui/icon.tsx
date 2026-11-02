import { SymbolView, type SymbolViewProps } from 'expo-symbols'

const ICONS = {
  menu: { ios: 'line.3.horizontal', android: 'menu', web: 'menu' },
  close: { ios: 'xmark', android: 'close', web: 'close' },
  more: { ios: 'ellipsis', android: 'more_horiz', web: 'more_horiz' },
  add: { ios: 'plus', android: 'add', web: 'add' },
  send: { ios: 'paperplane', android: 'send', web: 'send' },
  emoji: { ios: 'face.smiling', android: 'sentiment_satisfied', web: 'sentiment_satisfied' },
  reply: { ios: 'arrowshape.turn.up.left', android: 'reply', web: 'reply' },
  copy: { ios: 'doc.on.doc', android: 'content_copy', web: 'content_copy' },
  logout: { ios: 'rectangle.portrait.and.arrow.right', android: 'logout', web: 'logout' },
  delete: { ios: 'trash', android: 'delete', web: 'delete' },
  open: { ios: 'arrow.up.right.square', android: 'open_in_new', web: 'open_in_new' },
  down: { ios: 'arrow.down', android: 'arrow_downward', web: 'arrow_downward' },
  search: { ios: 'magnifyingglass', android: 'search', web: 'search' },
  offline: { ios: 'wifi.slash', android: 'wifi_off', web: 'wifi_off' },
  users: { ios: 'person.2', android: 'group', web: 'group' },
  refresh: { ios: 'arrow.triangle.2.circlepath', android: 'sync', web: 'sync' },
  sortAlpha: { ios: 'textformat', android: 'sort_by_alpha', web: 'sort_by_alpha' },
  clock: { ios: 'clock', android: 'schedule', web: 'schedule' },
  timer: { ios: 'timer', android: 'timer', web: 'timer' },
  ban: { ios: 'nosign', android: 'block', web: 'block' },
  pardon: { ios: 'checkmark.shield', android: 'verified_user', web: 'verified_user' },
  chevronRight: { ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' },
  back: { ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' },
  mention: { ios: 'at', android: 'alternate_email', web: 'alternate_email' },
  addMod: { ios: 'shield', android: 'add_moderator', web: 'add_moderator' },
  removeMod: { ios: 'shield.slash', android: 'remove_moderator', web: 'remove_moderator' },
  vip: { ios: 'diamond', android: 'diamond', web: 'diamond' },
  person: { ios: 'person.crop.square', android: 'account_box', web: 'account_box' },
  logs: { ios: 'scroll', android: 'receipt_long', web: 'receipt_long' },
  id: { ios: 'number', android: 'tag', web: 'tag' },
  markRead: { ios: 'checkmark.circle', android: 'done_all', web: 'done_all' },
  check: { ios: 'checkmark', android: 'check', web: 'check' },
  palette: { ios: 'paintpalette', android: 'palette', web: 'palette' },
  chat: { ios: 'text.bubble', android: 'chat', web: 'chat' },
  plug: { ios: 'powerplug', android: 'power', web: 'power' },
  bell: { ios: 'bell', android: 'notifications', web: 'notifications' },
  bellOff: { ios: 'bell.slash', android: 'notifications_off', web: 'notifications_off' },
  live: { ios: 'dot.radiowaves.left.and.right', android: 'sensors', web: 'sensors' },
  history: { ios: 'clock.arrow.circlepath', android: 'history', web: 'history' },
  undo: { ios: 'arrow.uturn.backward', android: 'undo', web: 'undo' },
  chevronUp: { ios: 'chevron.up', android: 'expand_less', web: 'expand_less' },
  bellBadge: { ios: 'bell.badge', android: 'notifications_active', web: 'notifications_active' },
  pencil: { ios: 'pencil', android: 'edit', web: 'edit' },
  battery: { ios: 'battery.100.bolt', android: 'battery_charging_full', web: 'battery_charging_full' },
  database: { ios: 'cylinder.split.1x2', android: 'database', web: 'database' },
  info: { ios: 'info.circle', android: 'info', web: 'info' },
  system: { ios: 'iphone', android: 'smartphone', web: 'smartphone' },
  sun: { ios: 'sun.max', android: 'light_mode', web: 'light_mode' },
  moon: { ios: 'moon', android: 'dark_mode', web: 'dark_mode' },
  share: { ios: 'square.and.arrow.up', android: 'share', web: 'share' },
  save: { ios: 'square.and.arrow.down', android: 'download', web: 'download' },
  restore: { ios: 'arrow.counterclockwise', android: 'restore', web: 'restore' },
  reset: { ios: 'arrow.uturn.backward', android: 'settings_backup_restore', web: 'settings_backup_restore' },
  settings: { ios: 'gearshape', android: 'settings', web: 'settings' },
  gift: { ios: 'gift', android: 'redeem', web: 'redeem' },
  star: { ios: 'star.fill', android: 'star', web: 'star' },
  megaphone: { ios: 'megaphone', android: 'campaign', web: 'campaign' },
  shield: { ios: 'shield', android: 'shield', web: 'shield' },
  firstMessage: { ios: 'text.bubble', android: 'add_comment', web: 'add_comment' },
  chatModes: { ios: 'shield.lefthalf.filled', android: 'swords', web: 'swords' },
} satisfies Record<string, SymbolViewProps['name']>

export type IconName = keyof typeof ICONS

export function Icon({
  name,
  size = 20,
  color,
}: {
  name: IconName
  size?: number
  color: string
}) {
  return <SymbolView name={ICONS[name]} size={size} tintColor={color} />
}
