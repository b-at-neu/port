// DESIGN §4 SessionPane · Checks — the latest run of each configured check, read from the session's transcript.
import { ListChecks } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { EmptyState } from '@/renderer/components/empty-state'
import { StatusPill } from '@/renderer/components/status-pill'
import { useNow } from '@/renderer/lib/clock'
import { formatAgoSince } from '@/renderer/lib/time'
import type { PillStatus } from '@/types/components'
import { CHECKS_NEVER_RAN, CHECKS_NONE_CONFIGURED, CHECKS_NO_REPO, CHECK_SHOW_IN_CONVERSATION, CHECK_STATUS_LABEL, checkMetaLine } from '@/renderer/session/pane/copy'
import type { CheckRow, CheckStatus, ChecksState } from '@/renderer/session/pane/checks-model'

const PILL: Readonly<Record<CheckStatus, PillStatus>> = { passed: 'success', failed: 'danger', running: 'working', 'not-run': 'idle' }

const EMPTY_COPY: Readonly<Record<Exclude<ChecksState, 'rows'>, string>> = {
  'no-repo': CHECKS_NO_REPO,
  'none-configured': CHECKS_NONE_CONFIGURED,
  'never-ran': CHECKS_NEVER_RAN,
}

export function ChecksTab({ rows, state, onReveal }: { readonly rows: readonly CheckRow[]; readonly state: ChecksState; readonly onReveal: (uuid: string) => void }) {
  if (state !== 'rows') return <EmptyState data-slot="checks-empty" icon={ListChecks} message={EMPTY_COPY[state]} />
  return (
    <ul data-slot="checks-tab" className="flex min-h-0 flex-col gap-3 overflow-y-auto">
      {rows.map((row) => (
        <CheckRowView key={row.run} row={row} onReveal={onReveal} />
      ))}
    </ul>
  )
}

function CheckRowView({ row, onReveal }: { readonly row: CheckRow; readonly onReveal: (uuid: string) => void }) {
  const now = useNow()
  const entryUuid = row.entryUuid
  const meta = row.status !== 'not-run' && row.ranAt !== null ? checkMetaLine(row.status, formatAgoSince(row.ranAt, now), row.durationMs) : null
  return (
    <li data-slot="check-row" data-status={row.status} className="flex flex-col gap-2">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="truncate font-mono text-small">{row.run}</span>
            </TooltipTrigger>
            <TooltipContent className="wrap-anywhere">{row.run}</TooltipContent>
          </Tooltip>
          {meta !== null ? <span className="text-meta text-muted-foreground">{meta}</span> : null}
        </div>
        <StatusPill status={PILL[row.status]} label={CHECK_STATUS_LABEL[row.status]} className="shrink-0" />
      </div>
      {row.status === 'failed' ? (
        <div className="flex flex-col gap-1.5 rounded-md border border-danger-pill p-2">
          {row.error !== null && row.error !== '' ? <pre className="max-h-40 overflow-auto whitespace-pre-wrap font-mono text-meta wrap-anywhere">{row.error}</pre> : null}
          {entryUuid !== null ? (
            <button
              type="button"
              onClick={() => onReveal(entryUuid)}
              className="self-start rounded-sm text-small text-primary-text outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {CHECK_SHOW_IN_CONVERSATION}
            </button>
          ) : null}
        </div>
      ) : null}
    </li>
  )
}
