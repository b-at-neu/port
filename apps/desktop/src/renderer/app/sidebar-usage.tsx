// DESIGN §4 SidebarUsage — 5-hour usage row, shown only when a plan-usage reading is available.
import { RefreshCw } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { useIpcQuery } from '@/renderer/data/query'
import { useNow } from '@/renderer/lib/clock'
import { usageMeterOf } from '@/renderer/session/controls-model'
import { UsageMeter } from '@/renderer/components/usage-meter'
import { USAGE_REFRESH } from '@/renderer/session/controls-copy'
import { IconButton } from '@/renderer/components/icon-button'

export function SidebarUsage() {
  const sessions = useIpcQuery('session.list')
  const planUsage = useIpcQuery('session.planUsage', undefined, { refetchInterval: 60_000 })
  const now = useNow()
  const queryClient = useQueryClient()
  const meter = usageMeterOf(sessions.data ?? [], planUsage.data ?? null, now)

  if (meter === null) return null

  const spinning = planUsage.isFetching || sessions.isFetching

  function refresh(): void {
    void queryClient.invalidateQueries({ queryKey: ['session.planUsage'] })
    void queryClient.invalidateQueries({ queryKey: ['session.list'] })
  }

  const refreshButton = (
    <IconButton label={USAGE_REFRESH} onClick={refresh} disabled={spinning}>
      <RefreshCw size={16} className={spinning ? 'animate-spin' : undefined} />
    </IconButton>
  )

  return (
    <div className="shrink-0 border-t border-border px-3 py-2">
      <UsageMeter meter={meter} now={now} refresh={refreshButton} />
    </div>
  )
}
