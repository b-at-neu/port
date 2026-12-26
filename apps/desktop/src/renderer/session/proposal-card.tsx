// The propose_tickets card: the tickets a scope session wants to create, a feedback textarea, and the operator's decisions.
import { useState } from 'react'
import { Button } from '@/renderer/components/ui/button'
import { PrimaryButton } from '@/renderer/components/primary-button'
import { Textarea } from '@/renderer/components/ui/textarea'
import { Markdown } from '@/renderer/components/markdown'
import { PhaseDot } from '@/renderer/components/phase-dot'
import { NEEDS_YOU_TONE } from '@/renderer/pipeline/phase-model'
import {
  PROPOSAL_CREATE,
  PROPOSAL_EPIC_TAG,
  PROPOSAL_EXISTING_TICKETS,
  PROPOSAL_FEEDBACK_PLACEHOLDER,
  PROPOSAL_HEADING,
  PROPOSAL_HIDE_BODY,
  PROPOSAL_MAKE_EPIC,
  PROPOSAL_MAKE_ONE_TICKET,
  PROPOSAL_NEW_TICKETS,
  PROPOSAL_REVISE,
  PROPOSAL_SENDING,
  PROPOSAL_SHOW_BODY,
  PROPOSAL_SIZE_FLAG,
  PROPOSAL_SIZE_FLAG_TIP,
  cardAnswerFailed,
  proposalBlockedBy,
  proposalMockups,
  proposalEstimate,
  proposalExistingLine,
} from '@/renderer/session/copy'
import { StatusPill } from '@/renderer/components/status-pill'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import type { CardDecision } from '@/utils/flow/cards'
import { overCap, type ExistingTicketProposal, type ProposedTicket, type TicketProposal } from '@/utils/scope/proposal'

interface ProposalCardProps {
  readonly proposal: TicketProposal
  readonly sending: boolean
  readonly error: string | null
  readonly onDecide: (decision: CardDecision) => void
}

function NewTicketRow({ ticket }: { readonly ticket: ProposedTicket }) {
  const [open, setOpen] = useState(false)
  return (
    <li className="flex flex-col gap-1 rounded-md bg-muted p-2">
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-meta text-foreground-secondary">{ticket.ref}</span>
        <span className="min-w-0 text-body font-medium">{ticket.title}</span>
        {ticket.epic ? <span className="shrink-0 rounded-full border border-border px-2 text-meta">{PROPOSAL_EPIC_TAG}</span> : null}
      </div>
      <p className="text-small text-foreground-secondary">{ticket.summary}</p>
      {ticket.ui ? <p className="text-small text-foreground-secondary">{proposalMockups(ticket.mockups)}</p> : null}
      {ticket.estimate === null ? null : (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-meta tabular-nums text-foreground-secondary">{proposalEstimate(ticket.estimate)}</p>
          {overCap(ticket.estimate) ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <span tabIndex={0} className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                  <StatusPill status="attention" label={PROPOSAL_SIZE_FLAG} />
                </span>
              </TooltipTrigger>
              <TooltipContent>{PROPOSAL_SIZE_FLAG_TIP}</TooltipContent>
            </Tooltip>
          ) : null}
        </div>
      )}
      {ticket.blockedBy.length > 0 ? <p className="text-meta text-foreground-secondary">{proposalBlockedBy(ticket.blockedBy)}</p> : null}
      <button type="button" className="self-start text-meta text-primary underline-offset-2 hover:underline" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {open ? PROPOSAL_HIDE_BODY : PROPOSAL_SHOW_BODY}
      </button>
      {open ? (
        <div className="max-h-[40vh] overflow-y-auto rounded-md bg-card p-2">
          <Markdown source={ticket.body} />
        </div>
      ) : null}
    </li>
  )
}

function ExistingTicketRow({ entry }: { readonly entry: ExistingTicketProposal }) {
  return (
    <li className="flex flex-col gap-0.5 rounded-md bg-muted p-2">
      <span className="text-body font-medium">{proposalExistingLine(entry.action, entry.key)}</span>
      <p className="text-small text-foreground-secondary">{entry.why}</p>
    </li>
  )
}

export function ProposalCard({ proposal, sending, error, onDecide }: ProposalCardProps) {
  const [feedback, setFeedback] = useState('')
  const revision = feedback.trim()
  const revising = revision !== ''
  const otherShape = proposal.shape === 'epic' ? 'one-ticket' : 'epic'

  return (
    <div data-slot="proposal-card" className="flex flex-col gap-3 min-w-0 wrap-break-word rounded-[10px] border border-border bg-card p-3">
      <div className="flex items-center gap-2">
        <PhaseDot tone={NEEDS_YOU_TONE} className="size-2 shrink-0" />
        <h3 className="min-w-0 text-body font-semibold">{PROPOSAL_HEADING}</h3>
      </div>
      <p className="text-small text-foreground-secondary">{proposal.why}</p>
      <div className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto">
        <section className="flex flex-col gap-1.5">
          <h4 className="text-meta font-semibold text-muted-foreground">{PROPOSAL_NEW_TICKETS}</h4>
          <ul className="flex flex-col gap-1.5">
            {proposal.tickets.map((ticket) => (
              <NewTicketRow key={ticket.ref} ticket={ticket} />
            ))}
          </ul>
        </section>
        {proposal.existing.length > 0 ? (
          <section className="flex flex-col gap-1.5">
            <h4 className="text-meta font-semibold text-muted-foreground">{PROPOSAL_EXISTING_TICKETS}</h4>
            <ul className="flex flex-col gap-1.5">
              {proposal.existing.map((entry) => (
                <ExistingTicketRow key={`${entry.action}-${entry.key}`} entry={entry} />
              ))}
            </ul>
          </section>
        ) : null}
      </div>
      <Textarea value={feedback} onChange={(event) => setFeedback(event.target.value)} placeholder={PROPOSAL_FEEDBACK_PLACEHOLDER} disabled={sending} rows={2} className="resize-none" />
      {error !== null ? <p className="text-meta text-destructive">{cardAnswerFailed(error)}</p> : null}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="outline" size="small" disabled={sending} onClick={() => onDecide({ kind: 'recut', shape: otherShape })}>
          {otherShape === 'epic' ? PROPOSAL_MAKE_EPIC : PROPOSAL_MAKE_ONE_TICKET}
        </Button>
        {revising ? (
          <PrimaryButton size="small" disabled={sending} onClick={() => onDecide({ kind: 'keep-editing', feedback: revision })}>
            {sending ? PROPOSAL_SENDING : PROPOSAL_REVISE}
          </PrimaryButton>
        ) : (
          <PrimaryButton size="small" disabled={sending} onClick={() => onDecide({ kind: 'approve' })}>
            {PROPOSAL_CREATE}
          </PrimaryButton>
        )}
      </div>
    </div>
  )
}
