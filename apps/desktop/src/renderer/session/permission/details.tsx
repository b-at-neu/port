// The prompt body the permission dialog and the inline card share.
import { Textarea } from '@/renderer/components/ui/textarea'
import type { PendingPermission } from '@/types/hosting'
import { blockedPathLine, decisionReasonLine, DENY_MESSAGE_LABEL, DENY_MESSAGE_MAXLENGTH, DENY_MESSAGE_PLACEHOLDER, INPUT_UNRENDERABLE_MESSAGE, type FormattedInput } from '@/renderer/session/permission/copy'

/** The description, decision-reason and blocked-path lines. */
export function PermissionLeadLines({ permission }: { readonly permission: PendingPermission }) {
  return (
    <>
      {permission.description !== null && permission.description !== '' ? <p className="text-small text-muted-foreground">{permission.description}</p> : null}
      {permission.decisionReason !== null && permission.decisionReason !== '' ? <p className="text-small text-muted-foreground">{decisionReasonLine(permission.decisionReason)}</p> : null}
      {permission.blockedPath !== null && permission.blockedPath !== '' ? <p className="text-small text-muted-foreground">{blockedPathLine(permission.blockedPath)}</p> : null}
    </>
  )
}

export function PermissionPrimary({ primary }: { readonly primary: string | null }) {
  return primary !== null ? <pre className="overflow-x-auto rounded-md bg-muted p-2 font-mono text-small whitespace-pre-wrap">{primary}</pre> : null
}

interface PermissionFullInputProps {
  readonly formatted: FormattedInput
  readonly message: string
  readonly onMessage: (message: string) => void
}

/** The full input verbatim, then the optional reason sent back with a denial — or the unrenderable notice. */
export function PermissionFullInput({ formatted, message, onMessage }: PermissionFullInputProps) {
  if (!formatted.ok) {
    return (
      <p role="alert" className="text-small text-danger-pill-foreground">
        {INPUT_UNRENDERABLE_MESSAGE}
      </p>
    )
  }
  return (
    <>
      <span className="text-meta font-medium text-muted-foreground">Full input</span>
      <pre className="max-h-64 overflow-auto rounded-md bg-muted p-2 font-mono text-meta whitespace-pre-wrap">{formatted.text}</pre>
      <label className="flex flex-col gap-1">
        <span className="text-meta font-medium text-muted-foreground">{DENY_MESSAGE_LABEL}</span>
        <Textarea value={message} maxLength={DENY_MESSAGE_MAXLENGTH} placeholder={DENY_MESSAGE_PLACEHOLDER} onChange={(event) => onMessage(event.target.value)} rows={2} />
      </label>
    </>
  )
}
