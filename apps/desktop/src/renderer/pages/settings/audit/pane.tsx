// The selected audit row's detail pane: its fields, the command that ran and the detail text.
import { DetailPane } from '@/renderer/components/detail-pane'
import { DetailFields } from '@/renderer/components/data-table'
import { PaneCloseButton } from '@/renderer/components/pane-close-button'
import { StatusPill } from '@/renderer/components/status-pill'
import { formatAgoSince } from '@/renderer/lib/time'
import { shortRepo } from '@/renderer/pages/settings/audit/model'
import { ACTOR_LABEL, CLOSE_PANE_LABEL, COMMAND_HEADING, DETAIL_HEADING, FIELD_LABEL, NO_COMMAND, NO_VALUE, targetLabel } from '@/renderer/pages/settings/audit/copy'
import type { AuditRowView } from '@/types/writes'

export function AuditPane({ row, readAt, onClose }: { readonly row: AuditRowView; readonly readAt: string; readonly onClose: () => void }) {
  const subtitle = [row.ticket, shortRepo(row.repo), formatAgoSince(row.at, new Date(readAt))].filter((part) => part !== null).join(' · ')
  return (
    <DetailPane aria-label={row.action} onClose={onClose} className="wrap-anywhere">
      <div className="flex items-start justify-between gap-2">
        <h2 className="min-w-0 break-all font-mono text-title font-semibold text-foreground">{row.action}</h2>
        <PaneCloseButton label={CLOSE_PANE_LABEL} onClick={onClose} />
      </div>
      <p className="text-small text-muted-foreground">{subtitle}</p>
      <DetailFields
        fields={[
          { label: FIELD_LABEL.time, value: row.at },
          { label: FIELD_LABEL.repository, value: row.repo },
          { label: FIELD_LABEL.ticket, value: row.ticket ?? NO_VALUE },
          { label: FIELD_LABEL.target, value: targetLabel(row.target) },
          { label: FIELD_LABEL.by, value: ACTOR_LABEL[row.actor] },
          { label: FIELD_LABEL.result, value: <StatusPill status={row.outcome.tone} label={row.outcome.label} /> },
        ]}
      />
      <h3 className="text-small font-semibold text-foreground">{COMMAND_HEADING}</h3>
      <pre className="whitespace-pre-wrap break-all rounded-md bg-muted p-2 font-mono text-meta text-foreground">{row.command ?? NO_COMMAND}</pre>
      {row.detail === null ? null : (
        <>
          <h3 className="text-small font-semibold text-foreground">{DETAIL_HEADING}</h3>
          <p className={row.outcome.tone === 'danger' ? 'text-small text-danger' : 'text-small text-muted-foreground'}>{row.detail}</p>
        </>
      )}
    </DetailPane>
  )
}
