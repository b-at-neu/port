// DESIGN §4 UsageMeter — two-row layout: label · refresh · reset, then track · percent; a "Limit reached" line between rows when reached.
import type { ReactNode } from 'react'
import { MeterBar } from '@/renderer/components/meter-bar'
import { formatClock } from '@/renderer/lib/time'
import { USAGE_REACHED, usageLabel, usageResets } from '@/renderer/session/controls-copy'
import type { UsageMeter as UsageMeterReading } from '@/types/session'

function fillOf(meter: UsageMeterReading): 'primary' | 'attention' | 'danger' {
  if (meter.status === 'rejected' || meter.bar?.level === 'critical') return 'danger'
  if (meter.bar?.level === 'warning') return 'attention'
  return 'primary'
}

export function UsageMeter({ meter, now, refresh }: { readonly meter: UsageMeterReading; readonly now: Date; readonly refresh: ReactNode }) {
  const { bar } = meter
  const resets = meter.resetsAt !== null ? formatClock(meter.resetsAt, now) : null
  const meterProps = bar !== null ? { role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': bar.percent, 'aria-label': usageLabel(meter.window) } : {}
  return (
    <div data-slot="usage-meter" data-status={meter.status} className="flex flex-col gap-1" {...meterProps}>
      <div className="flex flex-wrap items-center justify-between gap-x-2 text-meta">
        <span className="flex items-center gap-1">
          <span className="text-muted-foreground">{usageLabel(meter.window)}</span>
          {refresh}
        </span>
        {resets !== null ? <span className="tabular-nums text-foreground-secondary">{usageResets(resets)}</span> : null}
      </div>
      {meter.status === 'rejected' ? <p className="text-meta text-danger-pill-foreground">{USAGE_REACHED}</p> : null}
      {bar !== null ? (
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <MeterBar size="full" segments={[{ percent: bar.percent, fill: fillOf(meter) }]} />
          </div>
          <span className="shrink-0 tabular-nums text-foreground-secondary text-meta">{bar.percent}%</span>
        </div>
      ) : null}
    </div>
  )
}
