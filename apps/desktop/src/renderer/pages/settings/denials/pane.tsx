// The selected ledger entry's detail pane: its latest command and its recent hits.
import { DetailPane } from '@/renderer/components/detail-pane'
import { formatAgoSince } from '@/renderer/lib/time'
import { cappedHitsCopy, RECENT_HITS_HEADING } from '@/renderer/pages/settings/denials/copy'
import { hitLines } from '@/renderer/pages/settings/denials/model'
import type { DenialRowView } from '@/types/denial-ledger'

export function DenialPane({ row, now, onClose }: { readonly row: DenialRowView; readonly now: Date; readonly onClose: () => void }) {
  const { entry } = row
  const hits = hitLines(entry)
  return (
    <DetailPane aria-label={entry.rule} onClose={onClose}>
      <h2 className="break-all font-mono text-title font-semibold text-foreground">{entry.rule}</h2>
      <p className="text-small text-muted-foreground">
        {row.repoName} · ×{entry.count}
      </p>
      <p className="text-small text-muted-foreground">
        First seen {entry.firstSeenAt} · Last seen {entry.lastSeenAt}
      </p>
      <pre className="whitespace-pre-wrap break-all rounded-md bg-muted p-2 font-mono text-meta text-foreground">{entry.inputSummary}</pre>
      <h3 className="text-small font-semibold text-foreground">{RECENT_HITS_HEADING}</h3>
      <ul className="flex flex-col gap-2">
        {hits.map((hit) => (
          <li key={hit.key} className="flex flex-col">
            <span className="text-meta text-muted-foreground">{[formatAgoSince(hit.at, now), hit.agent, hit.ticket, hit.toolName].join(' · ')}</span>
            <span className="break-all font-mono text-meta text-foreground">{hit.inputSummary}</span>
          </li>
        ))}
      </ul>
      {entry.count > entry.recent.length ? <p className="text-meta text-muted-foreground">{cappedHitsCopy(entry.recent.length, entry.count)}</p> : null}
    </DetailPane>
  )
}
