// The Overview tab's upgrade card — what the upgrade will change, and the button that runs it.
import { Loader2 } from 'lucide-react'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { SettingsCard } from '@/renderer/components/settings-card'
import { StatusPill } from '@/renderer/components/status-pill'
import { Button } from '@/renderer/components/ui/button'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { useIpcQuery } from '@/renderer/data/query'
import { BADGE_PILL, upgradeConfirm, upgradePending, upgradeResultToast } from '@/renderer/pages/repositories/upgrade-model'
import { DISPATCH_HELD_LABEL, isLegacyConfig, openPrLine, openPrTooltip, OPEN_PR_LABEL, upgradeButtonLabel, upgradeCardDescription, upgradeCardTitle, UPGRADE_RETRY } from '@/renderer/pages/repositories/version-copy'
import type { UpgradePlanView } from '@/types/upgrade'
import type { RepoCompatibility, RepoId } from '@/utils/repos'

function openUrl(url: string): void {
  window.open(url, '_blank', 'noreferrer')
}

function CardBody({ plan, repoId, repoName, integration, held, compatibility }: { readonly plan: UpgradePlanView; readonly repoId: RepoId; readonly repoName: string; readonly integration: string; readonly held: boolean; readonly compatibility: RepoCompatibility }) {
  const upgrade = useActionMutation('repos.upgrade', {
    confirm: () => upgradeConfirm(plan, repoName, integration),
    toast: { pending: upgradePending(repoName), result: (result) => upgradeResultToast(result, repoName, openUrl) },
    invalidates: ['repos.upgradePlan', 'repos.list'],
  })
  const blocked = plan.openPr !== null
  const button = (
    <Button size="small" onClick={() => upgrade.request({ repoId })} disabled={upgrade.pending || blocked}>
      {upgrade.pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : null}
      {upgradeButtonLabel(plan.to)}
    </Button>
  )
  return (
    <SettingsCard
      title={upgradeCardTitle(plan.to)}
      description={upgradeCardDescription(plan.from, plan.to, isLegacyConfig(compatibility))}
      actions={held ? <StatusPill status="attention" label={DISPATCH_HELD_LABEL} /> : undefined}
    >
      <div data-slot="upgrade-card" className="flex flex-col gap-3">
        {plan.openPr === null ? null : (
          <p className="flex items-center gap-2 text-small text-foreground">
            {openPrLine(plan.openPr.number)}
            <Button variant="ghost" size="small" onClick={() => openUrl(plan.openPr?.url ?? '')}>
              {OPEN_PR_LABEL}
            </Button>
          </p>
        )}
        <ul className="flex flex-col gap-1">
          {plan.changes.map((change) => (
            <li key={`${change.target}-${change.badge}-${change.name}`} className="flex items-center gap-2 text-small">
              <StatusPill status={BADGE_PILL[change.badge].status} label={BADGE_PILL[change.badge].label} className="w-20 shrink-0" />
              <span className="font-mono text-foreground">{change.name}</span>
              <span className="text-muted-foreground">{change.reason}</span>
            </li>
          ))}
        </ul>
        {plan.notes.length > 0 ? (
          <ul className="flex flex-col gap-0.5 text-meta text-muted-foreground">
            {plan.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        ) : null}
        <div>
          {plan.openPr === null ? (
            button
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <span tabIndex={0} className="inline-block">
                  {button}
                </span>
              </TooltipTrigger>
              <TooltipContent>{openPrTooltip(plan.openPr.number)}</TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>
      {upgrade.confirmDialog}
    </SettingsCard>
  )
}

interface UpgradeCardProps {
  readonly repoId: RepoId
  readonly repoName: string
  readonly integration: string
  readonly held: boolean
  readonly compatibility: RepoCompatibility
}

export function UpgradeCard({ repoId, repoName, integration, held, compatibility }: UpgradeCardProps) {
  const query = useIpcQuery('repos.upgradePlan', { repoId })
  if (query.data === undefined) {
    return (
      <div className="flex flex-col gap-1">
        <Skeleton className="h-6 w-full" />
        <Skeleton className="h-6 w-full" />
        <Skeleton className="h-6 w-full" />
      </div>
    )
  }
  const reply = query.data
  if (!reply.ok) {
    return reply.kind === 'unreadable' ? (
      <ErrorBanner message={reply.message} action={{ label: UPGRADE_RETRY, onClick: () => void query.refetch() }} />
    ) : (
      <p className="text-small text-muted-foreground">{reply.message}</p>
    )
  }
  return <CardBody plan={reply.plan} repoId={repoId} repoName={repoName} integration={integration} held={held} compatibility={compatibility} />
}
