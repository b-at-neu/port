// The Overview tab's engineering standards card — whether the documents exist, and the button that starts an analysis in its own session.
import { useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { SettingsCard } from '@/renderer/components/settings-card'
import { Button } from '@/renderer/components/ui/button'
import { useIpcQuery } from '@/renderer/data/query'
import { STANDARDS_ACTION_LABEL, STANDARDS_DESCRIPTION, STANDARDS_TITLE } from '@/renderer/pages/repositories/standards-copy'
import { standardsView } from '@/renderer/pages/repositories/standards-model'
import type { RepoId } from '@/utils/repos'

export function StandardsCard({ repoId }: { readonly repoId: RepoId }) {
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
  if (!status.data.ok) return <ErrorBanner message={status.data.message} />
  const view = standardsView(status.data, new Date())
  const { running } = status.data

  return (
    <SettingsCard title={STANDARDS_TITLE} description={STANDARDS_DESCRIPTION}>
      <div data-slot="standards-card" className="flex flex-col gap-3">
        <div className="flex flex-col gap-0.5 text-small">
          <p className="text-foreground">{view.summary}</p>
          {view.design === null ? null : <p className="text-muted-foreground">{view.design}</p>}
        </div>
        {failure === null ? null : <ErrorBanner message={failure} />}
        <div>
          <Button
            size="small"
            variant={view.action === 'analyze' ? 'default' : 'outline'}
            disabled={start.pending}
            onClick={() => (running === null ? start.request({ repoId }) : void navigate({ to: ROUTE_IDS.session, search: { key: running } }))}
          >
            {STANDARDS_ACTION_LABEL[view.action]}
          </Button>
        </div>
      </div>
      {start.confirmDialog}
    </SettingsCard>
  )
}
