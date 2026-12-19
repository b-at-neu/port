// A read-only view of what each ready repository's own config sets, shown under the repository list.
import { Link } from '@tanstack/react-router'
import { SettingsCard } from '@/renderer/components/settings-card'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { WIDE_CARD } from '@/renderer/lib/layout'
import { CONFIG_ROW_LABEL, OFF_LABEL, ON_LABEL, OPEN_REPOSITORY, PER_REPOSITORY_NOTE, PER_REPOSITORY_TITLE } from '@/renderer/pages/repositories/copy'
import { isReadyRepo } from '@/utils/repos'
import type { RepositoryEntry } from '@/utils/repos'

type ReadyEntry = Extract<RepositoryEntry, { status: 'ready' }>

function ConfigRow({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 text-small">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-mono text-foreground">{value}</span>
    </div>
  )
}

function RepoConfigBlock({ entry }: { readonly entry: ReadyEntry }) {
  const { config } = entry
  return (
    <div data-slot="settings-repo-config" className="flex flex-col gap-1 rounded-md border border-border p-3">
      <div className="flex items-center justify-between">
        <span className="text-body font-medium text-foreground">{config.repo}</span>
        <Link to={ROUTE_IDS.settingsRepo} params={{ repoId: entry.id }} search={{ tab: 'overview' }} className="rounded text-small text-primary-text hover:underline focus-visible:ring-2 focus-visible:ring-ring">
          {OPEN_REPOSITORY}
        </Link>
      </div>
      <ConfigRow label={CONFIG_ROW_LABEL.plan} value={config.models.plan} />
      <ConfigRow label={CONFIG_ROW_LABEL.impl} value={config.models.impl} />
      <ConfigRow label={CONFIG_ROW_LABEL.review} value={config.models.review} />
      <ConfigRow label={CONFIG_ROW_LABEL.revise} value={config.models.revise} />
      <ConfigRow label={CONFIG_ROW_LABEL.reviewCycleCap} value={String(config.reviewCycleCap)} />
      <ConfigRow label={CONFIG_ROW_LABEL.approvalGate} value={config.modules.approvalGate ? ON_LABEL : OFF_LABEL} />
      <ConfigRow label={CONFIG_ROW_LABEL.budgetGate} value={config.budgetGate ? ON_LABEL : OFF_LABEL} />
      <ConfigRow label={CONFIG_ROW_LABEL.concurrency} value={String(config.concurrency.overlapThreshold)} />
      <ConfigRow label={CONFIG_ROW_LABEL.stacking} value={config.concurrency.stacking ? ON_LABEL : OFF_LABEL} />
    </div>
  )
}

export function RepoConfigCard({ repositories }: { readonly repositories: readonly RepositoryEntry[] }) {
  const ready = repositories.filter(isReadyRepo)
  if (ready.length === 0) return null

  return (
    <SettingsCard title={PER_REPOSITORY_TITLE} className={WIDE_CARD}>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 2xl:grid-cols-3">
        {ready.map((entry) => (
          <RepoConfigBlock key={entry.id} entry={entry} />
        ))}
      </div>
      <p className="text-small text-muted-foreground">{PER_REPOSITORY_NOTE}</p>
    </SettingsCard>
  )
}
