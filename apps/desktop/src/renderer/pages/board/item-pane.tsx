// The Board's detail pane content, inside the shared `DetailPane` shell:
// header, actions and decisions, `PhaseList`, the flat `SessionList`, and the hold footer.
import { ScrollText } from 'lucide-react'
import { useNavigate } from '@tanstack/react-router'
import { Button } from '@/renderer/components/ui/button'
import { DetailPane } from '@/renderer/components/detail-pane'
import { PaneCloseButton } from '@/renderer/components/pane-close-button'
import { PhaseList } from '@/renderer/components/phase-list'
import { PhasePill } from '@/renderer/components/phase-pill'
import { SessionList } from '@/renderer/components/session-list'
import type { BoardItemRow, TicketSessionLink } from '@/types/board'
import type { DispatchOwner } from '@/types/dispatch'
import type { TickReport } from '@/types/tick'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { CLOSE_DETAILS_LABEL, WRITE_HISTORY_LABEL } from '@/renderer/pages/board/copy'
import { PaneControls } from '@/renderer/pages/board/pane-controls'
import { OPEN_TICKET_LABEL, openPrLinkLabel } from '@/renderer/pipeline/copy'
import { stackedOnPaneLine } from '@/renderer/pipeline/stack-copy'
import { agentSummaryOf, phaseLabelFor, phaseToneFor, stageTargetsOf } from '@/renderer/pipeline/row-model'
import { itemNoteLines } from '@/renderer/pages/board/tick'
import { HoldFooter } from '@/renderer/pages/board/hold-footer'
import { phaseDetailsFor } from '@/renderer/pipeline/phase-history'
import { ticketViewOfItem } from '@/utils/pipeline/stages'
import { phaseOf } from '@/utils/pipeline/stages'
import { ticketSessionsFor } from '@/renderer/pipeline/ticket-sessions'
import { useIpcQuery } from '@/renderer/data/query'
import { useNow } from '@/renderer/lib/clock'
import { prSuffixOf } from '@/utils/tickets/ticket'
import { InlineMarkdown } from '@/renderer/components/markdown'

interface ItemPaneProps {
  readonly row: BoardItemRow
  readonly report: TickReport | undefined
  readonly owner: DispatchOwner
  readonly onClose: () => void
  readonly pageMinWidth?: number
}

export function ItemPane({ row, report, owner, onClose, pageMinWidth }: ItemPaneProps) {
  const { item, ticket } = row
  const navigate = useNavigate()

  const noteLines = report !== undefined ? itemNoteLines(report, item.number, owner) : []
  const agentSummary = agentSummaryOf(item.agents, item.sessions)

  const liveSessions = useIpcQuery('session.list')
  const sessionIndex = useIpcQuery('session.index')
  const now = useNow()
  const ticketSessions = ticketSessionsFor({
    repoId: item.repoId,
    targets: stageTargetsOf(row),
    index: sessionIndex.data ?? [],
    snapshots: liveSessions.data ?? [],
    issue: ticket.issue,
    pullRequest: ticket.pullRequest,
  })
  const view = ticketViewOfItem(item)
  const currentPhase = phaseOf(view)
  const liveStageLink = currentPhase === null ? undefined : ticketSessions.links.findLast((link) => link.state === 'live' && link.who.kind === 'stage' && link.phase === currentPhase)
  const phaseDetails = phaseDetailsFor({
    history: item.ticket?.history ?? [],
    view,
    viewer: row.viewer,
    now,
    currentCostUsd: liveStageLink?.costUsd ?? null,
  })

  function openSession(link: TicketSessionLink): void {
    if (link.open.kind === 'session') {
      void navigate({ to: ROUTE_IDS.session, search: { key: link.open.sessionKey } })
      return
    }
    void navigate({
      to: ROUTE_IDS.transcript,
      params: { sessionId: link.open.sessionId },
      search: { agentId: link.open.agentId, from: 'board', focusIndex: null, title: ticket.ref.title, item: null },
    })
  }

  const prSuffix = prSuffixOf(ticket.ref)

  return (
    <DetailPane onClose={onClose} pageMinWidth={pageMinWidth} className="wrap-anywhere">
      <div className="flex flex-col gap-1">
        <div className="flex items-start justify-between gap-2">
          <h2 title={ticket.ref.title} className="min-w-0 text-title font-semibold text-foreground"><InlineMarkdown source={ticket.ref.title} /></h2>
          <PaneCloseButton label={CLOSE_DETAILS_LABEL} onClick={onClose} />
        </div>
        <div className="flex flex-wrap items-center gap-2 text-small text-muted-foreground">
          <span>
            {ticket.ref.key}
            {prSuffix !== null ? ` ${prSuffix}` : ''}
          </span>
          <span>{item.repo}</span>
          <PhasePill tone={phaseToneFor(row)} label={phaseLabelFor(row)} />
        </div>
        <div className="flex flex-wrap items-center gap-3 text-small">
          {ticket.issue !== null ? (
            <a href={ticket.issue.url} target="_blank" rel="noreferrer" className="text-primary-text hover:underline">
              {OPEN_TICKET_LABEL}
            </a>
          ) : null}
          {ticket.pullRequest !== null ? (
            <a href={ticket.pullRequest.url} target="_blank" rel="noreferrer" className="text-primary-text hover:underline">
              {openPrLinkLabel(ticket.issue !== null ? ticket.pullRequest.number : null)}
            </a>
          ) : null}
        </div>
        {row.stack !== null ? (
          <div className="text-small">
            {row.stack.url !== null ? (
              <a href={row.stack.url} target="_blank" rel="noreferrer" className="text-primary-text hover:underline">
                {stackedOnPaneLine(row.stack)}
              </a>
            ) : (
              <span className="text-muted-foreground">{stackedOnPaneLine(row.stack)}</span>
            )}
          </div>
        ) : null}
      </div>
      <PaneControls key={`${row.item.repoId}#${String(row.item.number)}`} row={row} />
      <PhaseList view={view} details={phaseDetails} extraCurrentLine={agentSummary} />
      <SessionList links={ticketSessions.links} now={now} loading={sessionIndex.isPending} error={sessionIndex.isError} onOpen={openSession} />
      <Button variant="ghost" size="small" className="self-start" onClick={() => void navigate({ to: ROUTE_IDS.settings, search: { section: 'logs', log: 'audit', repo: item.repoId, number: item.number } })}>
        <ScrollText aria-hidden="true" className="size-3.5" />
        {WRITE_HISTORY_LABEL}
      </Button>
      <HoldFooter row={row} notes={noteLines} />
    </DetailPane>
  )
}
