// The Board pane's last block: why the ticket is held and what it waits for, then the pipeline's own notes.
import type { BoardItemRow } from '@/types/board'
import { BlockedOnDetail } from '@/renderer/pages/board/blocked-on-detail'
import { DispatchAnyway } from '@/renderer/pages/board/dispatch-anyway'
import { HELD_LABEL, PIPELINE_NOTES_LABEL, RECORD_HOLD_LINE, TICK_HOLD_LABEL, WAITING_ON_YOU_LABEL, waitingOnYouLine } from '@/renderer/pages/board/copy'
import { holdReasonsOf } from '@/renderer/pages/board/model'
import type { HoldReason } from '@/renderer/pages/board/model'
import { StackApprove } from '@/renderer/pages/board/stack-approve'
import { heldDetailCopy } from '@/renderer/pipeline/copy'

interface HoldFooterProps {
  readonly row: BoardItemRow
  readonly notes: readonly string[]
}

function Group({ label, lines }: { readonly label: string; readonly lines: readonly string[] }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-meta font-medium text-muted-foreground">{label}</span>
      {lines.map((line, index) => (
        <p key={`${index}-${line}`} className="text-small text-foreground-secondary">
          {line}
        </p>
      ))}
    </div>
  )
}

export function HoldFooter({ row, notes }: HoldFooterProps) {
  const reasons = holdReasonsOf(row)
  if (reasons.length === 0 && notes.length === 0) return null
  const { number } = row.ticket.ref
  const pr = row.ticket.pullRequest?.number ?? null

  const recordLines = reasons
    .filter((reason): reason is Extract<HoldReason, { readonly kind: 'held' }> => reason.kind === 'held')
    .map((reason) => RECORD_HOLD_LINE[reason.on])

  const tickLines = reasons
    .filter((reason): reason is Extract<HoldReason, { readonly kind: 'tick' }> => reason.kind === 'tick')
    .map((reason) => heldDetailCopy(reason.held, reason.owner))

  const contendedReasons = reasons.filter(
    (reason): reason is Extract<HoldReason, { readonly kind: 'tick' }> =>
      reason.kind === 'tick' && reason.held.reason === 'contended' && reason.held.contention !== null,
  )

  const stackableReasons = reasons.filter(
    (reason): reason is Extract<HoldReason, { readonly kind: 'tick' }> => reason.kind === 'tick' && reason.held.reason === 'stackable' && reason.held.recommend !== null,
  )

  return (
    <div className="flex flex-col gap-3 border-t pt-3">
      {reasons.map((reason) => {
        switch (reason.kind) {
          case 'blocked':
            return <BlockedOnDetail key="blocked" blockedOn={reason.blockedOn} number={number} />
          case 'waiting':
            return <Group key="waiting" label={WAITING_ON_YOU_LABEL} lines={[waitingOnYouLine(reason.gate, number, pr)]} />
          case 'held':
          case 'tick':
            return null
        }
      })}
      {recordLines.length > 0 ? <Group label={HELD_LABEL} lines={recordLines} /> : null}
      {tickLines.length > 0 ? <Group label={TICK_HOLD_LABEL} lines={tickLines} /> : null}
      {stackableReasons.map((reason) => (
        <StackApprove key={reason.held.number} repoId={row.item.repoId} number={row.item.number} held={reason.held} owner={reason.owner} />
      ))}
      {contendedReasons.map((reason) => (
        <DispatchAnyway key={reason.held.number} repoId={row.item.repoId} number={row.item.number} held={reason.held} owner={reason.owner} />
      ))}
      {notes.length > 0 ? <Group label={PIPELINE_NOTES_LABEL} lines={notes} /> : null}
    </div>
  )
}
