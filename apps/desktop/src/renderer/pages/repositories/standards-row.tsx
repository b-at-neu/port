// The engineering standards row — whether the documents exist, and the button that starts an analysis in its own session.
import { useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { SettingsRow } from '@/renderer/components/settings-section'
import { Button } from '@/renderer/components/ui/button'
import { useIpcQuery } from '@/renderer/data/query'
import { STANDARDS_ACTION_LABEL, STANDARDS_TITLE } from '@/renderer/pages/repositories/standards-copy'
import { standardsView } from '@/renderer/pages/repositories/standards-model'
import type { RepoId } from '@/utils/repos'

export function StandardsRow({ repoId }: { readonly repoId: RepoId }) {
  const navigate = useNavigate()
  const [failure, setFailure] = useState<string | null>(null)
  const status = useIpcQuery('analyze.status', { repoId })
  const start = useActionMutation('analyze.start', {
    invalidates: ['analyze.status'],
    onStart: () => setFailure(null),
    onResult: (reply) => {
      if (reply.ok) void navigate({ to: ROUTE_IDS.session, search: { key: reply.sessionKey } })
      else setFailure(reply.reason)
    },
  })

  if (status.data === undefined) return null
  if (!status.data.ok) return <ErrorBanner message={status.data.message} className="my-2" />
  const view = standardsView(status.data, new Date())
  const { running } = status.data

  return (
    <>
      <SettingsRow label={STANDARDS_TITLE} helper={view.summary}>
        <Button
          size="small"
          variant={view.action === 'analyze' ? 'default' : 'outline'}
          disabled={start.pending}
          onClick={() => (running === null ? start.request({ repoId }) : void navigate({ to: ROUTE_IDS.session, search: { key: running } }))}
        >
          {STANDARDS_ACTION_LABEL[view.action]}
        </Button>
      </SettingsRow>
      {failure === null ? null : <ErrorBanner message={failure} className="my-2" />}
      {start.confirmDialog}
    </>
  )
}
