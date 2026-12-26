// The Worktrees view's detail pane: one worktree or untracked folder, and the one way to remove it.
import { DetailPane } from '@/renderer/components/detail-pane'
import { DetailFields } from '@/renderer/components/data-table'
import { PaneCloseButton } from '@/renderer/components/pane-close-button'
import { Button } from '@/renderer/components/ui/button'
import { formatAgoSince } from '@/renderer/lib/time'
import { issueUrl } from '@/renderer/pages/settings/worktrees/columns'
import { DISCARD_LEFTOVER_LABEL } from '@/renderer/actions/leftover/copy'
import {
  BLOCKING_CALLOUT,
  CLOSE_PANE_LABEL,
  DELETE_FOLDER_ACTION,
  FIELD_LABEL,
  forcedActionLabel,
  lastSessionCopy,
  LEFTOVER_CALLOUT,
  NO_REMOVAL_COPY,
  NO_SESSION_RECORDED,
  NO_VALUE,
  OPEN_INCIDENTS_LINK,
  producerCopy,
  REMOVE_ACTION,
  STATUS_LABEL,
  uncommittedCopy,
  UNTRACKED_HINT,
} from '@/renderer/pages/settings/worktrees/copy'
import type { WorktreeRowView } from '@/renderer/pages/settings/worktrees/rows'

interface WorktreePaneProps {
  readonly row: WorktreeRowView
  readonly now: Date
  readonly onClose: () => void
  readonly onRemove: () => void
  readonly onOpenIncidents: () => void
}

function RemovalFooter({ row, onRemove }: { readonly row: WorktreeRowView; readonly onRemove: () => void }) {
  const { removal } = row
  if (removal.kind === 'none') return <p className="text-small text-muted-foreground">{NO_REMOVAL_COPY[removal.reason]}</p>
  const label = removal.kind === 'purge' ? DELETE_FOLDER_ACTION : removal.kind === 'forced' ? forcedActionLabel(removal.flags) : removal.kind === 'discard-leftover' ? DISCARD_LEFTOVER_LABEL : REMOVE_ACTION
  return (
    <Button variant="destructive" size="small" onClick={onRemove} className="self-start">
      {label}
    </Button>
  )
}

export function WorktreePane({ row, now, onClose, onRemove, onOpenIncidents }: WorktreePaneProps) {
  const { worktree, lastSession } = row
  const producer = worktree === null ? null : producerCopy(worktree.producer)
  return (
    <DetailPane aria-label={row.name} onClose={onClose} className="wrap-anywhere">
      <div className="flex items-start justify-between gap-2">
        <h2 className="min-w-0 break-all font-mono text-title font-semibold text-foreground">{row.name}</h2>
        <PaneCloseButton label={CLOSE_PANE_LABEL} onClick={onClose} />
      </div>
      {worktree === null ? (
        <>
          <DetailFields fields={[{ label: FIELD_LABEL.repository, value: row.repoName }, { label: FIELD_LABEL.path, value: <span className="font-mono text-meta">{row.path}</span> }]} />
          <p className="text-small text-muted-foreground">{UNTRACKED_HINT}</p>
        </>
      ) : (
        <DetailFields
          fields={[
            { label: FIELD_LABEL.path, value: <span className="font-mono text-meta">{row.path}</span> },
            { label: FIELD_LABEL.branch, value: <span className="font-mono text-meta">{row.branch ?? NO_VALUE}</span> },
            { label: FIELD_LABEL.repository, value: row.repoName },
            {
              label: FIELD_LABEL.ticket,
              value:
                row.number === null ? (
                  NO_VALUE
                ) : (
                  <a href={issueUrl(row.repoName, row.number)} target="_blank" rel="noreferrer" className="text-primary-text hover:underline">
                    #{row.number}
                    {row.title === null ? '' : ` ${row.title}`}
                  </a>
                ),
            },
            { label: FIELD_LABEL.status, value: STATUS_LABEL[row.status] },
            { label: FIELD_LABEL.lastSession, value: lastSession === null ? NO_SESSION_RECORDED : lastSessionCopy(lastSession.title, formatAgoSince(lastSession.startedAt, now), lastSession.live) },
            { label: FIELD_LABEL.uncommitted, value: uncommittedCopy(worktree.dirtyFiles) },
            { label: FIELD_LABEL.state, value: worktree.reason },
            ...(producer === null ? [] : [{ label: FIELD_LABEL.createdBy, value: producer }]),
          ]}
        />
      )}
      {row.blocking ? (
        <div className="rounded-md bg-muted p-2 text-small text-foreground">
          <p>{BLOCKING_CALLOUT}</p>
        </div>
      ) : null}
      {row.leftover ? (
        <div className="flex flex-col items-start gap-1 rounded-md bg-muted p-2 text-small text-foreground">
          <p>{LEFTOVER_CALLOUT}</p>
          <Button variant="outline" size="small" onClick={onOpenIncidents}>
            {OPEN_INCIDENTS_LINK}
          </Button>
        </div>
      ) : null}
      <RemovalFooter row={row} onRemove={onRemove} />
    </DetailPane>
  )
}
