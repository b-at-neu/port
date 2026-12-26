// The first-run notice: shown once on a build that can send, answered by Turn off or Keep on. The X and Esc count as Keep on.
import { useState } from 'react'
import { Button } from '@/renderer/components/ui/button'
import { PrimaryButton } from '@/renderer/components/primary-button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/renderer/components/ui/dialog'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { useIpcQuery } from '@/renderer/data/query'
import { CONSENT_SAVING, NOTICE_BODY, NOTICE_HELPER, NOTICE_KEEP_ON, NOTICE_TITLE, NOTICE_TURN_OFF, PRIVACY_LINK, TERMS_LINK, noticeToast } from '@/renderer/pages/settings/telemetry-copy'
import { noticeOpen } from '@/renderer/pages/settings/telemetry-model'

export function TelemetryNotice() {
  const query = useIpcQuery('telemetry.state')
  const [answered, setAnswered] = useState(false)
  const answer = useActionMutation('telemetry.consentSet', {
    invalidates: ['telemetry.state'],
    toast: { pending: CONSENT_SAVING, result: (result, input) => noticeToast(input.enabled, result) },
  })

  function choose(enabled: boolean): void {
    setAnswered(true)
    void answer.perform({ enabled })
  }

  return (
    <Dialog open={noticeOpen(query) && !answered} onOpenChange={(next) => !next && choose(true)}>
      <DialogContent data-slot="telemetry-notice">
        <DialogHeader>
          <DialogTitle>{NOTICE_TITLE}</DialogTitle>
          <DialogDescription>{NOTICE_BODY}</DialogDescription>
        </DialogHeader>
        {query.data === undefined ? null : (
          <div className="flex flex-wrap items-center gap-3 text-small">
            <a href={query.data.privacyUrl} target="_blank" rel="noreferrer" className="text-foreground underline">
              {PRIVACY_LINK}
            </a>
            <a href={query.data.termsUrl} target="_blank" rel="noreferrer" className="text-foreground underline">
              {TERMS_LINK}
            </a>
          </div>
        )}
        <p className="text-small text-muted-foreground">{NOTICE_HELPER}</p>
        <DialogFooter>
          <Button variant="outline" onClick={() => choose(false)}>
            {NOTICE_TURN_OFF}
          </Button>
          <PrimaryButton onClick={() => choose(true)}>{NOTICE_KEEP_ON}</PrimaryButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
