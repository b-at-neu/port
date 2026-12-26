// The Labels section — whether the config's labels exist on GitHub, and the button that creates the missing ones.
import { useQueryClient } from '@tanstack/react-query'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { SettingsRow, SettingsSection } from '@/renderer/components/settings-section'
import { StatusPill } from '@/renderer/components/status-pill'
import { ipcQueryOptions, useIpcQuery } from '@/renderer/data/query'
import { CreateLabelsButton } from '@/renderer/pages/repositories/create-labels-button'
import { labelSourceCopy, NOT_READ_YET, SECTION_TITLE, verdictCopy, vocabularyProblemCopy } from '@/renderer/pages/repositories/copy'
import { repoHealth } from '@/renderer/pages/repositories/health-model'
import type { PillStatus } from '@/types/components'
import type { VocabularyVerdict } from '@/utils/labels/vocabulary'
import type { RepoId, ResolvedRepoConfig } from '@/utils/repos'

const VERDICT_STATUS: Readonly<Record<VocabularyVerdict, PillStatus>> = {
  verified: 'success',
  partial: 'attention',
  'mis-resolved': 'attention',
  unverified: 'idle',
}

function presenceOf(present: boolean | null): { readonly status: PillStatus; readonly label: string } {
  if (present === null) return { status: 'idle', label: '—' }
  return present ? { status: 'success', label: 'Present' } : { status: 'attention', label: 'Missing' }
}

export function LabelsSection({ config, repoId }: { readonly config: ResolvedRepoConfig; readonly repoId: RepoId }) {
  const queryClient = useQueryClient()
  const snapshot = useIpcQuery('board.snapshot')
  const refresh = useActionMutation('board.refresh', {
    onResult: (fresh) => queryClient.setQueryData(ipcQueryOptions('board.snapshot').queryKey, fresh),
  })
  const { labels } = repoHealth(config, repoId, snapshot.data)

  if (labels === null) {
    return (
      <SettingsSection title={SECTION_TITLE.labels}>
        <SettingsRow label={NOT_READ_YET} />
      </SettingsSection>
    )
  }

  const missing = labels.rows.filter((row) => row.present !== true).length
  const creatable = labels.verdict === 'partial' || labels.verdict === 'mis-resolved'

  return (
    <SettingsSection
      title={SECTION_TITLE.labels}
      actions={creatable ? <CreateLabelsButton repoId={repoId} repoName={config.repo} missing={missing} onCreated={() => refresh.request({ repoId, source: 'github' })} /> : undefined}
    >
      <div data-slot="label-verdict" className="pb-1">
        <StatusPill status={VERDICT_STATUS[labels.verdict]} label={verdictCopy(labels.verdict, labels.rows.length, missing, labels.unverifiedReason)} className="max-w-full whitespace-normal" />
      </div>
      {labels.problems.map((problem, index) => (
        <p key={index} className="py-1 text-small text-attention-dot">
          {vocabularyProblemCopy(problem)}
        </p>
      ))}
      {labels.rows.map((row) => {
        const presence = presenceOf(row.present)
        return (
          <SettingsRow key={row.key} label={<span className="font-mono">{row.name}</span>} helper={`${row.roleDisplay} · ${labelSourceCopy(row.source)}`}>
            <StatusPill status={presence.status} label={presence.label} />
          </SettingsRow>
        )
      })}
    </SettingsSection>
  )
}
