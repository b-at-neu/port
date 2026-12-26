// The selected incident group's detail pane: what it means, what port did and the group's records.
import { useNavigate } from '@tanstack/react-router'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { Button } from '@/renderer/components/ui/button'
import { DetailPane } from '@/renderer/components/detail-pane'
import { DetailFields } from '@/renderer/components/data-table'
import { PaneCloseButton } from '@/renderer/components/pane-close-button'
import { ReadinessStates } from '@/renderer/components/readiness-states'
import { StatusPill } from '@/renderer/components/status-pill'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { useIpcQuery } from '@/renderer/data/query'
import { formatAgoSince } from '@/renderer/lib/time'
import { incidentRecordsDependency, recordRow } from '@/renderer/pages/settings/incidents/model'
import { BUCKET_MEANING, CLOSE_PANE_LABEL, FIELD_LABEL, OPEN_WORKTREES_LINK, RECORDS_HEADING, WHAT_HAPPENED_HEADING, WHAT_PORT_DID_HEADING } from '@/renderer/pages/settings/incidents/copy'
import type { IncidentGroupRow } from '@/types/incidents'
import type { RepoId } from '@/utils/repos'

export function IncidentPane({ row, repoId, readAt, onClose }: { readonly row: IncidentGroupRow; readonly repoId: RepoId | null; readonly readAt: string; readonly onClose: () => void }) {
  const meaning = BUCKET_MEANING[row.bucketId]
  const navigate = useNavigate()
  return (
    <DetailPane aria-label={row.bucket} onClose={onClose} className="wrap-anywhere">
      <div className="flex items-start justify-between gap-2">
        <StatusPill status={row.tone} label={row.bucket} />
        <PaneCloseButton label={CLOSE_PANE_LABEL} onClick={onClose} />
      </div>
      <p className="text-small text-muted-foreground">
        {row.repo} · ×{row.count} · {formatAgoSince(row.lastAt, new Date(readAt))}
      </p>
      <h3 className="text-small font-semibold text-foreground">{WHAT_HAPPENED_HEADING}</h3>
      <p className="text-small text-foreground">{meaning.happened}</p>
      <h3 className="text-small font-semibold text-foreground">{WHAT_PORT_DID_HEADING}</h3>
      <p className="text-small text-foreground">{meaning.did}</p>
      <DetailFields
        fields={[
          { label: FIELD_LABEL.stage, value: row.stage },
          { label: FIELD_LABEL.condition, value: <span className="font-mono text-meta">{row.condition}</span> },
          { label: FIELD_LABEL.firstSeen, value: row.firstAt },
          { label: FIELD_LABEL.lastSeen, value: row.lastAt },
          { label: FIELD_LABEL.tickets, value: row.tickets },
        ]}
      />
      {row.bucketId === 'leftover-worktree' ? (
        <Button variant="outline" size="small" className="self-start" onClick={() => void navigate({ to: ROUTE_IDS.settings, search: { section: 'logs', log: 'worktrees', repo: repoId } })}>
          {OPEN_WORKTREES_LINK}
        </Button>
      ) : null}
      <h3 className="text-small font-semibold text-foreground">{RECORDS_HEADING}</h3>
      <GroupRecords signature={row.signature} repoId={repoId} readAt={readAt} />
    </DetailPane>
  )
}

function GroupRecords({ signature, repoId, readAt }: { readonly signature: string; readonly repoId: RepoId | null; readonly readAt: string }) {
  const list = useIpcQuery('incidents.list', { repoId, signature })
  return (
    <ReadinessStates
      deps={[incidentRecordsDependency(list)]}
      retries={[list.refetch]}
      isEmpty={false}
      loading={
        <div className="flex flex-col gap-1 pb-2">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
        </div>
      }
      empty={null}
    >
      {list.data?.ok !== true ? null : (
        <ul className="flex flex-col gap-1 pb-2">
          {list.data.records.map((record) => {
            const view = recordRow(record)
            const parts = [formatAgoSince(view.at, new Date(readAt)), view.ticket, view.action, view.outcome, ...(view.heads === null ? [] : [`head ${view.heads}`])]
            return (
              <li key={view.key} className="font-mono text-meta text-muted-foreground">
                {parts.join(' · ')}
              </li>
            )
          })}
        </ul>
      )}
    </ReadinessStates>
  )
}
