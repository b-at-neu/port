// The By command and By actor detail panes.
import { DetailPane } from '@/renderer/components/detail-pane'
import { DetailFields } from '@/renderer/components/data-table'
import { PaneCloseButton } from '@/renderer/components/pane-close-button'
import { actorAttributionPill, breakdownCopy, burstWindowCopy, CLOSE_PANE_LABEL, exactOrDash, FIELD_LABEL } from '@/renderer/pages/settings/denials/copy'
import type { ActorRowView, ShapeRowView } from '@/renderer/pages/settings/denials/model'

function PaneHeader({ title, onClose }: { readonly title: string; readonly onClose: () => void }) {
  return (
    <div className="flex items-start justify-between gap-2">
      <h2 className="min-w-0 break-all font-mono text-title font-semibold text-foreground">{title}</h2>
      <PaneCloseButton label={CLOSE_PANE_LABEL} onClick={onClose} />
    </div>
  )
}

export function ShapeDetailPane({ row, onClose }: { readonly row: ShapeRowView; readonly onClose: () => void }) {
  const { group } = row
  return (
    <DetailPane aria-label={group.shape} onClose={onClose} className="wrap-anywhere">
      <PaneHeader title={group.shape} onClose={onClose} />
      <DetailFields
        fields={[
          { label: FIELD_LABEL.repository, value: row.repoName },
          { label: FIELD_LABEL.firstSeen, value: exactOrDash(group.firstSeen) },
          { label: FIELD_LABEL.lastSeen, value: exactOrDash(group.lastSeen) },
          { label: FIELD_LABEL.breakdown, value: breakdownCopy(group.counts) },
          ...(group.burst === null ? [] : [{ label: FIELD_LABEL.burst, value: burstWindowCopy(group.burst.startedAt, group.burst.endedAt) }]),
        ]}
      />
      <pre className="whitespace-pre-wrap break-all rounded-md bg-muted p-2 font-mono text-meta text-foreground">{group.sample}</pre>
    </DetailPane>
  )
}

export function ActorDetailPane({ row, onClose }: { readonly row: ActorRowView; readonly onClose: () => void }) {
  const { group } = row
  return (
    <DetailPane aria-label={group.key} onClose={onClose} className="wrap-anywhere">
      <PaneHeader title={group.key} onClose={onClose} />
      <DetailFields
        fields={[
          { label: FIELD_LABEL.repository, value: row.repoName },
          { label: FIELD_LABEL.attribution, value: actorAttributionPill(group.actor, group.attribution).label },
          { label: FIELD_LABEL.firstSeen, value: exactOrDash(group.firstSeen) },
          { label: FIELD_LABEL.lastSeen, value: exactOrDash(group.lastSeen) },
          { label: FIELD_LABEL.breakdown, value: breakdownCopy(group.counts) },
          ...(group.attribution?.kind === 'attributed' ? [{ label: FIELD_LABEL.lastActive, value: exactOrDash(group.attribution.lastActivityAt) }] : []),
        ]}
      />
    </DetailPane>
  )
}
