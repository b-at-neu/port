// DESIGN §4 SidebarUsage — 5-hour usage row, always shown above the sidebar footer; — when there is no reading.
import { useIpcQuery } from '@/renderer/data/query'
import { useNow } from '@/renderer/lib/clock'
import { usageMeterOf } from '@/renderer/session/controls-model'
import { UsageMeter } from '@/renderer/components/usage-meter'
import { NO_READING, usageLabel } from '@/renderer/session/controls-copy'

export function SidebarUsage() {
  const sessions = useIpcQuery('session.list')
  const planUsage = useIpcQuery('session.planUsage', undefined, { refetchInterval: 60_000 })
  const now = useNow()
  const meter = usageMeterOf(sessions.data ?? [], planUsage.data ?? null, now)

  return (
    <div className="border-t border-border px-3 py-2">
      {meter !== null ? (
        <UsageMeter meter={meter} now={now} />
      ) : (
        <div className="flex items-baseline justify-between gap-2 text-meta">
          <span className="text-muted-foreground">{usageLabel('five-hour')}</span>
          <span className="text-foreground-secondary">{NO_READING}</span>
        </div>
      )}
    </div>
  )
}
