// Self-contained GitHub device-flow sign-in widget used in the setup checklist and Settings.
import { Loader2 } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { useIpcQuery } from '@/renderer/data/query'
import {
  COPY_CODE,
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

/** Polls every 2 s while authorizing, every 30 s otherwise, so the UI reflects
 *  token refresh or sign-out that happens in main without an explicit user action. */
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

  const status = identity.data

  if (status?.kind === 'signed-in') {
    return (
      <>
        <span className="text-small text-muted-foreground">{status.login}</span>
        <Button variant="secondary" size="small" disabled={signOut.pending} onClick={() => signOut.request(undefined)}>
          {SIGN_OUT}
        </Button>
        {signOut.confirmDialog}
      </>
    )
  }

  if (status?.kind === 'authorizing') {
    return (
      <>
        <span className="text-small text-muted-foreground">{WAITING_FOR_AUTH}</span>
        <code className="font-mono text-small text-foreground-secondary">{status.userCode}</code>
        <Button variant="secondary" size="small" onClick={() => void navigator.clipboard.writeText(status.userCode)}>
          {COPY_CODE}
        </Button>
        <Button variant="secondary" size="small" asChild>
          <a href={status.verificationUri} target="_blank" rel="noreferrer">
            {OPEN_GITHUB}
          </a>
        </Button>
      </>
    )
  }

  if (status?.kind === 'failed') {
    return (
      <>
        <span className="text-small text-muted-foreground">{SIGN_IN_FAILED}</span>
        <Button variant="secondary" size="small" disabled={start.pending} onClick={() => void start.perform(undefined)}>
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
    <Button variant="secondary" size="small" disabled={start.pending} onClick={() => void start.perform(undefined)}>
      {start.pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
      {start.pending ? PENDING_LABEL['sign-in'] : SIGN_IN_TO_GITHUB}
    </Button>
  )
}
