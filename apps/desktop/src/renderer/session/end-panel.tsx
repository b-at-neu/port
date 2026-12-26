// The end-of-session panel below the conversation — title, body, the SDK's
// own message, a runtime diagnosis when there is one, and New session.
import { Button } from '@/renderer/components/ui/button'
import { RUNTIME_COPY } from '@/renderer/lib/runtime-copy'
import type { SessionEnd } from '@/types/hosting'
import { endBody, END_COPY, NEW_SESSION_BUTTON } from '@/renderer/session/copy'

export function EndPanel({ end, onNewSession }: { readonly end: SessionEnd; readonly onNewSession: () => void }) {
  const copy = END_COPY[end.reason]
  const diagnosisCopy = end.diagnosis !== null ? RUNTIME_COPY[end.diagnosis] : null

  return (
    <div className="flex max-h-[40vh] min-w-0 shrink-0 flex-col gap-2 overflow-y-auto rounded-lg border border-border p-4 wrap-break-word">
      <h2 className="text-title font-semibold">{copy.title}</h2>
      <p className="text-small text-muted-foreground">{endBody(end)}</p>
      {end.message !== null ? <pre className="break-words rounded-md bg-muted p-2 font-mono text-meta whitespace-pre-wrap">{end.message}</pre> : null}
      {diagnosisCopy !== null ? (
        <div className="flex flex-col gap-1">
          <h3 className="text-small font-medium">{diagnosisCopy.title}</h3>
          <p className="text-small text-muted-foreground">{diagnosisCopy.body}</p>
        </div>
      ) : null}
      <Button size="small" className="shrink-0 self-start" onClick={onNewSession}>
        {NEW_SESSION_BUTTON}
      </Button>
    </div>
  )
}
