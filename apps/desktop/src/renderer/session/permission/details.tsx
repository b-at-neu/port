// The prompt body the inline permission card renders.
import { DiffView } from '@/renderer/components/diff-view'
import { Textarea } from '@/renderer/components/ui/textarea'
import type { PendingPermission } from '@/types/hosting'
import type { FileDiff } from '@/utils/sessions/transcript'
import { blockedPathLine, decisionReasonLine, DENY_MESSAGE_LABEL, DENY_MESSAGE_MAXLENGTH, DENY_MESSAGE_PLACEHOLDER, EMPTY_WRITE_LINE, INPUT_UNRENDERABLE_MESSAGE, REPLACE_ALL_LINE, type FormattedInput } from '@/renderer/session/permission/copy'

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
  return primary !== null ? <pre className="break-words rounded-md bg-muted p-2 font-mono text-small whitespace-pre-wrap">{primary}</pre> : null
}

/** The red/green line diff of an edit request; `replace_all` adds a note under it. */
export function PermissionEditDiff({ diff, replaceAll }: { readonly diff: FileDiff; readonly replaceAll: boolean }) {
  return (
    <div data-slot="permission-diff" className="flex flex-col gap-1">
      {diff.hunks.length === 0 ? (
        <p className="text-small text-muted-foreground">{EMPTY_WRITE_LINE}</p>
      ) : (
        <div className="max-h-80 overflow-auto rounded-lg">
          <DiffView diff={diff} header={false} hunkHeaders={false} />
        </div>
      )}
      {replaceAll ? <p className="text-small text-muted-foreground">{REPLACE_ALL_LINE}</p> : null}
    </div>
  )
}

/** The unrenderable notice, else the full input verbatim. */
export function PermissionInputBlock({ formatted }: { readonly formatted: FormattedInput }) {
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
    </>
  )
}

interface DenyReasonFieldProps {
  readonly message: string
  readonly onMessage: (message: string) => void
}

/** The optional reason sent back with a denial. */
export function DenyReasonField({ message, onMessage }: DenyReasonFieldProps) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-meta font-medium text-muted-foreground">{DENY_MESSAGE_LABEL}</span>
      <Textarea value={message} maxLength={DENY_MESSAGE_MAXLENGTH} placeholder={DENY_MESSAGE_PLACEHOLDER} onChange={(event) => onMessage(event.target.value)} rows={2} />
    </label>
  )
}
