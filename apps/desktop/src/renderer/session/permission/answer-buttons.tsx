// The Deny / Allow once / Allow for this session row of the inline permission card.
import { useCallback, useState } from 'react'
import { Button } from '@/renderer/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import type { PendingPermission, PermissionDecision } from '@/types/hosting'
import { ALLOW_ONCE_LABEL, ALLOW_SESSION_LABEL, DENY_LABEL, grantSummaryLine, SENDING_LABEL } from '@/renderer/session/permission/copy'

const WAIT_TOOLTIP = 'Wait a moment before allowing.'
const ARM_DELAY_MS = 600

/** Allow stays disarmed for a beat after the prompt mounts, so a keystroke aimed elsewhere can't approve it. `armRef` goes on any element that mounts with the prompt. */
export function useArmDelay() {
  const [armed, setArmed] = useState(false)
  const armRef = useCallback((node: HTMLElement | null) => {
    if (node === null) return
    const timer = setTimeout(() => setArmed(true), ARM_DELAY_MS)
    return () => clearTimeout(timer)
  }, [])
  return { armed, armRef }
}

interface AnswerButtonsProps {
  readonly permission: PendingPermission
  readonly inputRenderable: boolean
  readonly armed: boolean
  readonly sending: PermissionDecision | null
  readonly autoFocusDeny: boolean
  readonly onAnswer: (decision: PermissionDecision) => void
}

export function AnswerButtons({ permission, inputRenderable, armed, sending, autoFocusDeny, onAnswer }: AnswerButtonsProps) {
  const busy = sending !== null
  return (
    <>
      <Button variant="outline" autoFocus={autoFocusDeny} disabled={busy} onClick={() => onAnswer('deny')}>
        {sending === 'deny' ? SENDING_LABEL : DENY_LABEL}
      </Button>
      {inputRenderable ? (
        <>
          <AllowButton armed={armed} busy={busy} onClick={() => onAnswer('allow-once')} label={sending === 'allow-once' ? SENDING_LABEL : ALLOW_ONCE_LABEL} variant="outline" />
          {permission.sessionGrant !== null ? (
            <div className="flex min-w-0 max-w-full flex-col gap-1">
              <AllowButton armed={armed} busy={busy} onClick={() => onAnswer('allow-session')} label={sending === 'allow-session' ? SENDING_LABEL : ALLOW_SESSION_LABEL} variant="default" />
              <p className="text-meta wrap-anywhere text-muted-foreground">{grantSummaryLine(permission.sessionGrant)}</p>
            </div>
          ) : null}
        </>
      ) : null}
    </>
  )
}

function AllowButton({ armed, busy, onClick, label, variant }: { readonly armed: boolean; readonly busy: boolean; readonly onClick: () => void; readonly label: string; readonly variant: 'outline' | 'default' }) {
  const disabled = busy || !armed
  const button = (
    <Button variant={variant} disabled={disabled} onClick={onClick}>
      {label}
    </Button>
  )
  if (armed) return button
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span>{button}</span>
      </TooltipTrigger>
      <TooltipContent>{WAIT_TOOLTIP}</TooltipContent>
    </Tooltip>
  )
}
