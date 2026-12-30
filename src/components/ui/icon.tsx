import { SymbolView } from 'expo-symbols'

import { ICONS, type IconName } from '@/components/ui/icon-names'

export type { IconName }

export function Icon({ name, size = 20, color }: { name: IconName; size?: number; color: string }) {
  return <SymbolView name={ICONS[name]} size={size} tintColor={color} />
}
