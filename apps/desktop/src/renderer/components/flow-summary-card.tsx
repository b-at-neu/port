// What a scope session reports at its end: the tickets it created and updated, and the way into the Backlog.
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Button } from '@/renderer/components/ui/button'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { FLOW_SUMMARY_EPIC_TAG, FLOW_SUMMARY_HEADING, FLOW_SUMMARY_OPEN_BACKLOG, FLOW_SUMMARY_STOPPED_HEADING, flowSummaryStopped, flowSummaryUpdated } from '@/renderer/components/conversation-copy'
import type { ScopeSummary } from '@/utils/scope/proposal'
import type { RepoId } from '@/utils/repos'

export function FlowSummaryCard({ summary }: { readonly summary: ScopeSummary }) {
  const navigate = useNavigate()
  const client = useQueryClient()

  function openBacklog(): void {
    void client.invalidateQueries({ queryKey: ['backlog.list'] })
    void client.invalidateQueries({ queryKey: ['backlog.detail'] })
    void navigate({ to: ROUTE_IDS.backlog, search: { repo: summary.repoId as RepoId } })
  }

  return (
    <div data-slot="flow-summary-card" className="flex flex-col gap-2 rounded-[10px] border border-border bg-card p-3">
      <h3 className="text-body font-semibold">{summary.stopped === null ? FLOW_SUMMARY_HEADING : FLOW_SUMMARY_STOPPED_HEADING}</h3>
      {summary.stopped !== null ? <p className="text-small wrap-anywhere text-muted-foreground">{flowSummaryStopped(summary.stopped.reason)}</p> : null}
      <ul className="flex flex-col gap-1">
        {summary.created.map((ticket) => (
          <li key={ticket.key} className="flex items-center gap-2 text-small">
            <span className="shrink-0 font-mono text-meta text-muted-foreground">{ticket.key}</span>
            <span className="min-w-0 wrap-anywhere">{ticket.title}</span>
            {ticket.epic ? <span className="shrink-0 rounded-full border border-border px-2 text-meta">{FLOW_SUMMARY_EPIC_TAG}</span> : null}
          </li>
        ))}
      </ul>
      {summary.updated.length > 0 ? <p className="text-small wrap-anywhere text-muted-foreground">{flowSummaryUpdated(summary.updated)}</p> : null}
      <div className="flex justify-end">
        <Button size="small" onClick={openBacklog}>
          {FLOW_SUMMARY_OPEN_BACKLOG}
        </Button>
      </div>
    </div>
  )
}
