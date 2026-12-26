// DESIGN §4 ContextMeter — the controls box's label row with the token counts, over a full-width 6px track.
import { MeterBar } from '@/renderer/components/meter-bar'
import { CONTEXT_CAPTION, NO_READING } from '@/renderer/session/controls-copy'
import { contextPercent, formatTokens, type SessionUsage } from '@/utils/hosting/usage'

export function ContextMeter({ usage }: { readonly usage: SessionUsage | null }) {
  const percent = contextPercent(usage)
  const reading = usage !== null && percent !== null ? `${String(percent)}% · ${formatTokens(usage.contextTokens)} of ${formatTokens(usage.contextWindow)}` : NO_READING

  return (
    <div role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? undefined} aria-label="Context used" data-slot="context-meter" className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-meta">
        <span className="text-muted-foreground">{CONTEXT_CAPTION}</span>
        <span className="tabular-nums text-foreground-secondary">{reading}</span>
      </div>
      <MeterBar size="full" segments={percent === null ? [] : [{ percent, fill: 'primary' }]} />
    </div>
  )
}
