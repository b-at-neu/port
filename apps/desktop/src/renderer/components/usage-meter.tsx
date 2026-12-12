// DESIGN §4 UsageMeter — the limit's label, its reset time and a status pill; no track until a percentage exists.
import { StatusPill } from '@/renderer/components/status-pill'
import { formatClock } from '@/renderer/lib/time'
import { USAGE_NEARING, USAGE_REACHED, USAGE_REACHED_LINE, usageLabel, usageResets } from '@/renderer/session/controls-copy'
import type { UsageMeter as UsageMeterReading } from '@/types/session'

export function UsageMeter({ meter, now }: { readonly meter: UsageMeterReading; readonly now: Date }) {
  return (
    <div data-slot="usage-meter" data-status={meter.status} className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2 text-meta">
        <span className="flex items-center gap-2">
          <span className="text-muted-foreground">{usageLabel(meter.window)}</span>
          {meter.status === 'warning' ? <StatusPill status="attention" label={USAGE_NEARING} /> : null}
          {meter.status === 'rejected' ? <StatusPill status="danger" label={USAGE_REACHED} /> : null}
        </span>
        {meter.resetsAt !== null ? <span className="tabular-nums text-foreground-secondary">{usageResets(formatClock(meter.resetsAt, now))}</span> : null}
      </div>
      {meter.status === 'rejected' ? <p className="text-meta text-danger-pill-foreground">{USAGE_REACHED_LINE}</p> : null}
    </div>
  )
}
