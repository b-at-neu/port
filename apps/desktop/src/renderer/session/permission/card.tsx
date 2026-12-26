// The inline permission card — answers a prompt in place above the composer. Not modal: no autofocus, no Esc-to-deny.
import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/renderer/components/ui/collapsible'
import { PhaseDot } from '@/renderer/components/phase-dot'
import { NEEDS_YOU_TONE } from '@/renderer/pipeline/phase-model'
import { useAnswerPermission } from '@/renderer/actions/answer-permission'
import type { QueuedPermission } from '@/types/permission'
import { AnswerButtons, useArmDelay } from '@/renderer/session/permission/answer-buttons'
import { DenyReasonField, PermissionEditDiff, PermissionInputBlock, PermissionLeadLines, PermissionPrimary } from '@/renderer/session/permission/details'
import { editDiffOf } from '@/renderer/session/permission/edit-diff'
import { CARD_HIDE_INPUT, CARD_HIDE_REASON, CARD_SHOW_INPUT, CARD_SHOW_REASON, cardContextLine, formatInput, headingText, IPC_FAILURE_MESSAGE, primaryLine, WHY_LABEL } from '@/renderer/session/permission/copy'

interface PermissionCardProps {
  readonly item: QueuedPermission
  readonly total: number
}

export function PermissionCard({ item, total }: PermissionCardProps) {
  const { permission } = item
  const [message, setMessage] = useState('')
  const [open, setOpen] = useState(false)
  const { armed, armRef } = useArmDelay()
  const { answer, sending, failed } = useAnswerPermission()
  const formatted = formatInput(permission.input)
  const context = cardContextLine(permission.agentId, total)
  const diff = formatted.ok ? editDiffOf(permission.toolName, permission.input, item.root) : null

  return (
    <div ref={armRef} data-slot="permission-card" className="flex flex-col gap-3 min-w-0 wrap-break-word rounded-[10px] border border-border bg-card p-3">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <PhaseDot tone={NEEDS_YOU_TONE} className="size-2 shrink-0" />
          <h3 className="min-w-0 text-body font-semibold">{headingText(permission)}</h3>
        </div>
        {permission.protectedPath !== null ? <p className="font-mono text-small">{permission.protectedPath}</p> : null}
        {permission.agentReason !== null ? (
          <p data-slot="permission-reason" className="text-small">
            <span className="font-medium">{WHY_LABEL}</span> {permission.agentReason}
          </p>
        ) : null}
        {context !== null ? <p className="text-small text-muted-foreground">{context}</p> : null}
      </div>

      <PermissionLeadLines permission={permission} />
      {permission.protectedPath === null ? <PermissionPrimary primary={primaryLine(permission.toolName, permission.input, item.root)} /> : null}
      {diff !== null ? <PermissionEditDiff diff={diff} replaceAll={permission.input['replace_all'] === true} /> : null}

      <Collapsible open={open} onOpenChange={setOpen} className="flex flex-col gap-2">
        <CollapsibleTrigger className="flex w-fit items-center gap-1 text-meta font-medium text-muted-foreground hover:text-foreground">
          <ChevronRight aria-hidden className={open ? 'size-3 rotate-90' : 'size-3'} />
          {diff !== null ? (open ? CARD_HIDE_REASON : CARD_SHOW_REASON) : open ? CARD_HIDE_INPUT : CARD_SHOW_INPUT}
        </CollapsibleTrigger>
        <CollapsibleContent className="flex flex-col gap-2">
          {diff === null ? <PermissionInputBlock formatted={formatted} /> : null}
          {formatted.ok ? <DenyReasonField message={message} onMessage={setMessage} /> : null}
        </CollapsibleContent>
      </Collapsible>

      {failed ? (
        <p role="alert" className="text-small text-danger-pill-foreground">
          {IPC_FAILURE_MESSAGE}
        </p>
      ) : null}

      <div className="flex flex-wrap items-start justify-end gap-2">
        <AnswerButtons permission={permission} inputRenderable={formatted.ok} armed={armed} sending={sending} autoFocusDeny={false} onAnswer={(decision) => void answer(item, decision, message)} />
      </div>
    </div>
  )
}
