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
