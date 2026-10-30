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
