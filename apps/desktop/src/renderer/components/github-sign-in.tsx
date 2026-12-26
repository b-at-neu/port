// Self-contained GitHub device-flow sign-in widget used in the setup checklist and Settings.
import { Check, Loader2 } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { useIpcQuery } from '@/renderer/data/query'
import { isMacPlatform } from '@/renderer/lib/platform'
import { primaryChordLabel } from '@/renderer/lib/primary-chord'
import {
  CANCEL,
  COPY_CODE,
  ENTER_CODE_AT,
  GITHUB_SIGNED_IN,
  GITHUB_UNAVAILABLE,
  OPEN_GITHUB,
  PENDING_LABEL,
  SIGN_IN_FAILED,
  SIGN_IN_TO_GITHUB,
  SIGN_OUT,
  SIGN_OUT_CONFIRM_BODY,
  SIGN_OUT_CONFIRM_TITLE,
  TRY_AGAIN,
  WAITING_FOR_AUTH,
} from '@/renderer/lib/setup-copy'

/** Polls every 2 s while authorizing, every 30 s otherwise. */
const REFETCH_INTERVAL = (data: { kind: string } | undefined): number => (data?.kind === 'authorizing' ? 2_000 : 30_000)

/** Renders into the action column of a SetupChecklist row or inline in a Settings section. */
export function GithubSignIn() {
  const identity = useIpcQuery('auth.status', undefined, { refetchInterval: REFETCH_INTERVAL })
  const start = useActionMutation('auth.start', { invalidates: ['auth.status'] })
  const signOut = useActionMutation('auth.signOut', {
    invalidates: ['auth.status'],
    confirm: () => ({
      title: SIGN_OUT_CONFIRM_TITLE,
      description: SIGN_OUT_CONFIRM_BODY,
      confirmLabel: SIGN_OUT,
      tone: 'destructive' as const,
    }),
  })
  const cancel = useActionMutation('auth.signOut', { invalidates: ['auth.status'] })

  const status = identity.data

  if (status?.kind === 'signed-in') {
    return (
      <>
        <Check aria-hidden="true" className="size-4 text-success-dot" />
        <span className="text-small text-muted-foreground">{GITHUB_SIGNED_IN}</span>
        <span className="min-w-0 text-small wrap-anywhere text-muted-foreground">{status.login}</span>
        <Button variant="outline" size="small" disabled={signOut.pending} onClick={() => signOut.request(undefined)}>
          {SIGN_OUT}
        </Button>
        {signOut.confirmDialog}
      </>
    )
  }

  if (status?.kind === 'authorizing') {
    return (
      <>
        <span className="text-small text-muted-foreground">{ENTER_CODE_AT}</span>
        <code className="font-mono text-base tracking-widest text-foreground">{status.userCode}</code>
        <Button variant="secondary" size="small" onClick={() => void navigator.clipboard.writeText(status.userCode)}>
          {COPY_CODE}
        </Button>
        <Button variant="default" size="small" asChild>
          <a href={status.verificationUri} target="_blank" rel="noreferrer">
            {OPEN_GITHUB}
            <kbd aria-hidden="true" className="ml-0.5 font-sans text-meta opacity-70">
              {primaryChordLabel(isMacPlatform())}
            </kbd>
          </a>
        </Button>
        <Button variant="ghost" size="small" disabled={cancel.pending} onClick={() => cancel.request(undefined)}>
          {CANCEL}
        </Button>
        <span className="flex items-center gap-1.5 text-small text-muted-foreground">
          <Loader2 aria-hidden="true" className="size-3 animate-spin" />
          {WAITING_FOR_AUTH}
        </span>
      </>
    )
  }

  if (status?.kind === 'failed') {
    return (
      <>
        <span className="text-small text-muted-foreground">{SIGN_IN_FAILED}</span>
        <Button variant="default" size="small" disabled={start.pending} onClick={() => void start.perform(undefined)}>
          {TRY_AGAIN}
        </Button>
      </>
    )
  }

  if (status?.kind === 'unavailable') {
    return <span className="text-small text-muted-foreground">{GITHUB_UNAVAILABLE}</span>
  }

  // signed-out or loading
  return (
    <Button variant="default" size="small" disabled={start.pending} onClick={() => void start.perform(undefined)}>
      {start.pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
      {start.pending ? PENDING_LABEL['sign-in'] : SIGN_IN_TO_GITHUB}
    </Button>
  )
}
