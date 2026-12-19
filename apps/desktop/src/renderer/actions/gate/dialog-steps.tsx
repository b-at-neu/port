import type { ReactNode } from 'react'
import { Button } from '@/renderer/components/ui/button'
import { PrimaryButton } from '@/renderer/components/primary-button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { DialogFooter, DialogHeader, DialogTitle } from '@/renderer/components/ui/dialog'
import { Textarea } from '@/renderer/components/ui/textarea'
import { Markdown } from '@/renderer/components/markdown'
import type { GatePreflight, GateVerdict } from '@/types/gate'
import type { OwnershipSummary } from '@/types/writes'
import { closeGateDialog } from '@/renderer/actions/gate/controller'
import { FEEDBACK_LABEL, FEEDBACK_PLACEHOLDER, approveDisabledReason, requestChangesDisabledReason, assigneeNoteCopy, autoPlanNoteCopy, feedbackHint, gateDisabledReason, noPlanNoteCopy, primaryApproveLabel, refusedVerdictCopy, sessionRequiredCopy } from '@/renderer/actions/gate/copy'

function Aside({ line, note }: { readonly line: string; readonly note: string | null }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-md bg-muted px-3 py-2 text-small">
      <span>{line}</span>
      {note !== null && note !== '' ? <span className="text-meta text-muted-foreground">{note}</span> : null}
    </div>
  )
}

export function LoadingStep({ hint }: { readonly hint: string }) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>Plan gate</DialogTitle>
      </DialogHeader>
      <p className="text-small text-muted-foreground">{hint}</p>
    </>
  )
}

interface ReviewingProps {
  readonly preflight: GatePreflight
  readonly verdict: Extract<GateVerdict, { readonly kind: 'answerable' }>
  readonly ownership: OwnershipSummary
  readonly text: string
  readonly onTextChange: (text: string) => void
  readonly onCancel: () => void
  readonly onRequestChanges: () => void
  readonly onApprove: () => void
}

function ReasonTip({ reason, children }: { readonly reason: string | null; readonly children: ReactNode }) {
  if (reason === null) return children
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0}>{children}</span>
      </TooltipTrigger>
      <TooltipContent>{reason}</TooltipContent>
    </Tooltip>
  )
}

export function ReviewingStep({ preflight, verdict, ownership, text, onTextChange, onCancel, onRequestChanges, onApprove }: ReviewingProps) {
  const disabledReason = gateDisabledReason(ownership)
  const requestChangesReason = requestChangesDisabledReason(ownership, text)
  const approveReason = approveDisabledReason(ownership, text)
  const required = preflight.sessionRequired && preflight.sessionRequiredReason !== null ? sessionRequiredCopy(preflight.number, preflight.title, preflight.sessionRequiredReason, ownership) : null

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          #{preflight.number} · {preflight.title}
        </DialogTitle>
      </DialogHeader>
      <a href={preflight.url} target="_blank" rel="noreferrer" className="text-small text-primary-text hover:underline">
        Open on GitHub
      </a>
      {required !== null ? (
        <div className="flex flex-col gap-1 rounded-md bg-attention-pill px-3 py-2 text-small text-attention-pill-foreground">
          <span className="font-medium">{required.banner}</span>
          <span>{required.note}</span>
          {required.launchLine !== null ? <code className="rounded bg-background/50 px-1.5 py-1 font-mono text-meta">{required.launchLine}</code> : null}
        </div>
      ) : null}
      {preflight.autoPlan ? <p className="text-small text-muted-foreground">{autoPlanNoteCopy(ownership)}</p> : null}
      {verdict.assignedElsewhere.map((login) => (
        <p key={login} className="text-small text-muted-foreground">
          {assigneeNoteCopy(login)}
        </p>
      ))}
      {verdict.noPlanBlock ? <p className="text-small text-muted-foreground">{noPlanNoteCopy()}</p> : null}
      <Markdown source={preflight.planMarkdown ?? preflight.ticketMarkdown} className="min-h-0 flex-1 overflow-y-auto rounded-md border border-border p-3" />
      <label className="flex flex-col gap-1">
        <span className="text-small text-muted-foreground">{FEEDBACK_LABEL}</span>
        <Textarea value={text} onChange={(event) => onTextChange(event.target.value)} rows={3} placeholder={FEEDBACK_PLACEHOLDER} />
      </label>
      <p className="text-meta text-muted-foreground">{feedbackHint(preflight.number)}</p>
      {disabledReason !== null ? <Aside line={disabledReason} note={null} /> : null}
      <DialogFooter>
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <ReasonTip reason={requestChangesReason}>
          <Button variant="outline" onClick={onRequestChanges} disabled={requestChangesReason !== null}>
            Request changes
          </Button>
        </ReasonTip>
        <ReasonTip reason={approveReason}>
          <PrimaryButton onClick={onApprove} disabled={approveReason !== null}>
            {primaryApproveLabel(preflight.sessionRequired, ownership)}
          </PrimaryButton>
        </ReasonTip>
      </DialogFooter>
    </>
  )
}

export function RefusedStep({ number, verdict, onRetry }: { readonly number: number; readonly verdict: Exclude<GateVerdict, { readonly kind: 'answerable' }>; readonly onRetry: () => void }) {
  const copy = refusedVerdictCopy(number, verdict)
  return (
    <>
      <DialogHeader>
        <DialogTitle>{copy.line}</DialogTitle>
      </DialogHeader>
      {copy.note !== null ? <p className="text-small text-muted-foreground">{copy.note}</p> : null}
      <DialogFooter>
        <Button variant="outline" onClick={onRetry}>
          Show me the current state
        </Button>
        <PrimaryButton onClick={closeGateDialog}>Dismiss</PrimaryButton>
      </DialogFooter>
    </>
  )
}

export function ErrorStep({ line, note }: { readonly line: string; readonly note: string }) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>{line}</DialogTitle>
      </DialogHeader>
      <p className="text-small text-muted-foreground">{note}</p>
      <DialogFooter>
        <PrimaryButton onClick={closeGateDialog}>Dismiss</PrimaryButton>
      </DialogFooter>
    </>
  )
}
