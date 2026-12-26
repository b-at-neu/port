// Settings → Usage & storage: spend by repository and period, plus app data, plugin cache and worktree disk use.
import { useNavigate } from '@tanstack/react-router'
import { Loader2, Wallet } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { EmptyState } from '@/renderer/components/empty-state'
import { optionalDependency } from '@/renderer/components/readiness'
import { useIpcQuery } from '@/renderer/data/query'
import { ROUTE_IDS } from '@/renderer/app/routes'
import {
  CALCULATING_LABEL,
  cardReadError,
  CLEAN_UP_LABEL,
  OTHER_FOLDERS,
  RECALCULATE_LABEL,
  SPEND_COLUMNS,
  SPEND_EMPTY,
  SPEND_SUBJECT,
  SPEND_TITLE,
  STORAGE_SUBJECT,
  STORAGE_TITLE,
} from '@/renderer/pages/settings/copy'
import { SettingsRow } from '@/renderer/components/settings-section'
import { QuerySection } from '@/renderer/pages/settings/query-section'
import { sizeText, usageCell, usageFootnote } from '@/renderer/pages/settings/usage-model'
import type { StorageEntry } from '@/types/settings'

function SizeCell({ entry }: { readonly entry: StorageEntry }) {
  const text = sizeText(entry.size)
  if (entry.size.ok) return <span className="shrink-0 tabular-nums text-foreground">{text}</span>
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className="shrink-0 rounded text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {text}
        </span>
      </TooltipTrigger>
      <TooltipContent>{entry.size.message}</TooltipContent>
    </Tooltip>
  )
}

function SpendCard() {
  const usage = useIpcQuery('usage.summary')
  const repos = useIpcQuery('repos.list')
  const names: Record<string, string> = {}
  if (repos.data?.ok === true) {
    for (const entry of repos.data.repositories) names[entry.id] = 'config' in entry ? entry.config.repo : entry.displayName
  }

  return (
    <QuerySection
      title={SPEND_TITLE}
      query={usage}
      waitFor={[optionalDependency(repos)]}
      onRetry={() => void repos.refetch()}
      errorMessage={cardReadError(SPEND_SUBJECT)}
      loading={<Skeleton className="h-24 w-full" />}
      isEmpty={(summary) => summary.rows.length === 0}
      empty={<EmptyState icon={Wallet} message={SPEND_EMPTY} className="py-6" />}
    >
      {(summary) => (
        <>
          <table className="w-full text-small">
            <thead>
              <tr className="text-left text-meta text-muted-foreground">
                {SPEND_COLUMNS.map((column) => (
                  <th key={column} className="py-1 font-medium">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {summary.rows.map((row) => (
                <tr key={row.repoId ?? 'other'} data-slot="usage-row" className="border-t border-border">
                  <td className="py-1.5 pr-2 wrap-anywhere text-foreground">{row.repoId === null ? OTHER_FOLDERS : (names[row.repoId] ?? row.repoId)}</td>
                  <td className="py-1.5 pr-2 whitespace-nowrap tabular-nums text-foreground-secondary">{usageCell(row.today)}</td>
                  <td className="py-1.5 pr-2 whitespace-nowrap tabular-nums text-foreground-secondary">{usageCell(row.week)}</td>
                  <td className="py-1.5 pr-2 whitespace-nowrap tabular-nums text-foreground-secondary">{usageCell(row.month)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-small text-muted-foreground">{usageFootnote(summary.since)}</p>
        </>
      )}
    </QuerySection>
  )
}

function StorageCard() {
  const storage = useIpcQuery('storage.report')
  const navigate = useNavigate()

  const recalculate = (
    <Button variant="outline" size="small" disabled={storage.isFetching} onClick={() => void storage.refetch()}>
      {storage.isFetching ? (
        <>
          <Loader2 aria-hidden="true" className="animate-spin" />
          {CALCULATING_LABEL}
        </>
      ) : (
        RECALCULATE_LABEL
      )}
    </Button>
  )

  return (
    <QuerySection title={STORAGE_TITLE} actions={recalculate} query={storage} errorMessage={cardReadError(STORAGE_SUBJECT)} loading={<Skeleton className="h-24 w-full" />}>
      {(report) => (
        <>
          {[...report.appData, report.pluginCache].map((entry) => (
            <SettingsRow key={entry.path} label={entry.label} helper={<span title={entry.path} className="block max-w-96 truncate font-mono">{entry.path}</span>}>
              <SizeCell entry={entry} />
            </SettingsRow>
          ))}
          {report.worktrees.map((entry) => (
            <SettingsRow key={entry.path} label={entry.label} helper={<span title={entry.path} className="block max-w-96 truncate font-mono">{entry.path}</span>}>
              <SizeCell entry={entry} />
              <Button variant="outline" size="small" onClick={() => void navigate({ to: ROUTE_IDS.settings, search: { section: 'logs', log: 'worktrees', repo: entry.repoId } })}>
                {CLEAN_UP_LABEL}
              </Button>
            </SettingsRow>
          ))}
        </>
      )}
    </QuerySection>
  )
}

export function UsageTab() {
  return (
    <>
      <SpendCard />
      <StorageCard />
    </>
  )
}
