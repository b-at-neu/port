// DESIGN §3 Session header — 44px: #N and title, one pill, Close session, and the Rename menu for an own session.
import { Button } from '@/renderer/components/ui/button'
import { ScreenHeader } from '@/renderer/components/screen-header'
import { PhasePill } from '@/renderer/components/phase-pill'
import { headerPillOf } from '@/renderer/session/model'
import { SessionMenu } from '@/renderer/session/session-menu'
import { CLOSE_BUTTON, CLOSING_BUTTON } from '@/renderer/session/copy'
import { sessionDisplayLabel } from '@/utils/hosting/label'
import type { HostedSessionSnapshot } from '@/types/hosting'

export function SessionHeader({ snapshot, repoLabel, onClose }: { readonly snapshot: HostedSessionSnapshot; readonly repoLabel: string; readonly onClose: () => void }) {
  const pill = headerPillOf(snapshot)
  const closing = snapshot.phase === 'closing'
  const title = sessionDisplayLabel({ title: snapshot.title, origin: snapshot.origin }, repoLabel)

  return (
    <ScreenHeader className="justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2">
        {snapshot.stage !== null ? <span className="shrink-0 font-mono text-muted-foreground">#{snapshot.stage.number}</span> : null}
        <span className="min-w-0 truncate" title={title}>
          {title}
        </span>
        {pill !== null ? <PhasePill tone={pill.tone} label={pill.label} className="shrink-0 whitespace-nowrap" /> : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Button variant="outline" size="small" disabled={closing} onClick={onClose}>
          {closing ? CLOSING_BUTTON : CLOSE_BUTTON}
        </Button>
        {snapshot.stage === null ? <SessionMenu sessionKey={snapshot.sessionKey} /> : null}
      </div>
    </ScreenHeader>
  )
}
