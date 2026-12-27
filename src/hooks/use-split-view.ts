import { useMemo } from 'react'

import { usePeepochat } from '@/context/peepochat-context'
import { useCanSplit } from '@/hooks/use-adaptive-layout'
import { findSplit } from '@/lib/peepochat/splits'

export function useSplitView() {
  const { splits, activeChannelLogin } = usePeepochat()
  const canSplit = useCanSplit()
  const pair = canSplit ? (findSplit(splits, activeChannelLogin)?.channels ?? null) : null
  const visibleLogins = useMemo<readonly string[]>(
    () => pair ?? (activeChannelLogin ? [activeChannelLogin] : []),
    [activeChannelLogin, pair],
  )
  return { canSplit, visibleLogins }
}
