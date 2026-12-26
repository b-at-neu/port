// The selected ledger entry's detail pane: its fields, latest input and recent hits.
import { DetailPane } from '@/renderer/components/detail-pane'
import { DetailFields } from '@/renderer/components/data-table'
import { PaneCloseButton } from '@/renderer/components/pane-close-button'
import { formatAgoSince } from '@/renderer/lib/time'
import { STAGE_AGENT_NAMES } from '@/renderer/pipeline/copy'
import { CLOSE_PANE_LABEL, cappedHitsCopy, FIELD_LABEL, RECENT_HITS_HEADING } from '@/renderer/pages/settings/denials/copy'
import { hitLines, ticketRef } from '@/renderer/pages/settings/denials/model'
import type { DenialRowView } from '@/types/denial-ledger'

export function DenialPane({ row, now, onClose }: { readonly row: DenialRowView; readonly now: Date; readonly onClose: () => void }) {
  const { entry } = row
  const hits = hitLines(entry)
  return (
    <DetailPane aria-label={entry.rule} onClose={onClose} className="wrap-anywhere">
      <div className="flex items-start justify-between gap-2">
        <h2 className="min-w-0 break-all font-mono text-title font-semibold text-foreground">{entry.rule}</h2>
        <PaneCloseButton label={CLOSE_PANE_LABEL} onClick={onClose} />
      </div>
      <DetailFields
        fields={[
          { label: FIELD_LABEL.repository, value: row.repoName },
          { label: FIELD_LABEL.stage, value: STAGE_AGENT_NAMES[row.stage] },
          { label: FIELD_LABEL.count, value: <span className="tabular-nums">×{entry.count}</span> },
          { label: FIELD_LABEL.firstSeen, value: entry.firstSeenAt },
          { label: FIELD_LABEL.lastSeen, value: entry.lastSeenAt },
          { label: FIELD_LABEL.lastTicket, value: ticketRef(row.stage, entry.number) },
        ]}
      />
      <pre className="whitespace-pre-wrap break-all rounded-md bg-muted p-2 font-mono text-meta text-foreground">{entry.inputSummary}</pre>
      <h3 className="text-small font-semibold text-foreground">{RECENT_HITS_HEADING}</h3>
      <ul className="flex flex-col gap-2">
        {hits.map((hit) => (
          <li key={hit.key} className="flex flex-col">
            <span className="text-meta text-muted-foreground">{[formatAgoSince(hit.at, now), STAGE_AGENT_NAMES[hit.agent], hit.ticket, hit.toolName].join(' · ')}</span>
            <span className="break-all font-mono text-meta text-foreground">{hit.inputSummary}</span>
          </li>
        ))}
      </ul>
      {entry.count > entry.recent.length ? <p className="text-meta text-muted-foreground">{cappedHitsCopy(entry.recent.length, entry.count)}</p> : null}
    </DetailPane>
  )
}
