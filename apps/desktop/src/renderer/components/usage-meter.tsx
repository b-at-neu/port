// DESIGN §4 UsageMeter — the limit's label, its reset time and a status pill; with a plan-usage reading it also shows the percentage and a full-width track.
import { MeterBar } from '@/renderer/components/meter-bar'
import { StatusPill } from '@/renderer/components/status-pill'
import { formatClock } from '@/renderer/lib/time'
import { USAGE_NEARING, USAGE_REACHED, USAGE_REACHED_LINE, usageLabel, usagePercentResets, usageResets } from '@/renderer/session/controls-copy'
import type { UsageMeter as UsageMeterReading } from '@/types/session'

function fillOf(meter: UsageMeterReading): 'primary' | 'attention' | 'danger' {
  if (meter.status === 'rejected') return 'danger'
  return meter.bar?.level === 'normal' ? 'primary' : 'attention'
}

export function UsageMeter({ meter, now }: { readonly meter: UsageMeterReading; readonly now: Date }) {
  const { bar } = meter
  const resets = meter.resetsAt !== null ? formatClock(meter.resetsAt, now) : null
  const right = bar !== null && resets !== null ? usagePercentResets(bar.percent, resets) : resets !== null ? usageResets(resets) : null
  const meterProps = bar !== null ? { role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': bar.percent, 'aria-label': usageLabel(meter.window) } : {}
  return (
    <div data-slot="usage-meter" data-status={meter.status} className="flex flex-col gap-1" {...meterProps}>
      <div className="flex items-center justify-between gap-2 text-meta">
        <span className="flex items-center gap-2">
          <span className="text-muted-foreground">{usageLabel(meter.window)}</span>
          {meter.status === 'warning' ? <StatusPill status="attention" label={USAGE_NEARING} /> : null}
          {meter.status === 'rejected' ? <StatusPill status="danger" label={USAGE_REACHED} /> : null}
        </span>
        {right !== null ? <span className="tabular-nums text-foreground-secondary">{right}</span> : null}
      </div>
      {bar !== null ? <MeterBar size="full" segments={[{ percent: bar.percent, fill: fillOf(meter) }]} /> : null}
      {meter.status === 'rejected' ? <p className="text-meta text-danger-pill-foreground">{USAGE_REACHED_LINE}</p> : null}
    </div>
  )
}
