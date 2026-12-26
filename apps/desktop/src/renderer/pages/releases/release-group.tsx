// The Releases screen's body: the repository's upcoming release with the one action its phase allows, then its published releases.
import { useState } from 'react'
import type { ReactNode } from 'react'
import { ExternalLink, Loader2, Tag } from 'lucide-react'
import { Button } from '@/renderer/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { EmptyState } from '@/renderer/components/empty-state'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { IconButton } from '@/renderer/components/icon-button'
import { StatusPill } from '@/renderer/components/status-pill'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { exactTime, formatAgoSince } from '@/renderer/lib/time'
import { bumpBranchName } from '@/utils/release/format'
import type { useListSelection } from '@/renderer/app/list-selection'
import type { ReleaseGroupView, ReleaseInfo, ReleaseRunRequest, ReleaseRunResult, ReleaseStatus } from '@/types/release'
import type { ActionToast } from '@/types/toast'
import type { RepoId } from '@/utils/repos'
import { CutDialog } from '@/renderer/pages/releases/cut-dialog'
import { MergedPrs } from '@/renderer/pages/releases/merged-prs'
import { GuidedPublish } from '@/renderer/pages/releases/guided-publish'
import { PrePublishBlocked } from '@/renderer/pages/releases/prepublish-blocked'
import { PublishCard } from '@/renderer/pages/releases/publish-card'
import {
  LATEST_TAG,
  NO_RELEASES,
  OPENED_TOAST,
  bumpOutcomeCopy,
  OPENING_PENDING,
  OPEN_BUMP_PR,
  OPEN_ON_GITHUB,
  OPEN_PR,
  OPEN_RELEASE_ACTION,
  OPEN_RELEASE_PR,
  PREVIOUS_RELEASES,
  PRERELEASE_TAG,
  WAITING_BUMP_COPY,
  WAITING_ON_YOU,
  abandonedCopy,
  bumpedCopy,
  conflictCopy,
  mutedLine,
  noMergedPrsCopy,
  publishedToast,
  publishingPending,
  runProblemCopy,
  waitingMergeCopy,
} from '@/renderer/pages/releases/copy'

const LINK_CLASS = 'text-primary-text hover:underline'

type RowProps = ReturnType<ReturnType<typeof useListSelection>['rowProps']>
type RunStep = Omit<Extract<ReleaseRunRequest, { step: 'open' }>, 'repoId'> | Omit<Extract<ReleaseRunRequest, { step: 'publish' }>, 'repoId'>

export function releaseKey(repoId: RepoId, tag: string): string {
  return `${repoId}:${tag}`
}

function releaseToast(version: string, integration: string, result: ReleaseRunResult): ActionToast {
  const plain = { description: null, action: null, cancel: null } as const
  if (result.kind === 'opened') return { ...plain, tone: 'success', title: OPENED_TOAST, description: bumpOutcomeCopy(result.bump, bumpBranchName(version), integration, version) }
  if (result.kind === 'published') return { ...plain, tone: 'success', title: publishedToast(version), action: { label: OPEN_RELEASE_ACTION, onClick: () => window.open(result.url, '_blank', 'noreferrer') } }
  return { ...plain, tone: 'error', title: runProblemCopy(result) }
}

function PrLink({ href, label }: { readonly href: string; readonly label: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={LINK_CLASS}>
      {label}
    </a>
  )
}

function PendingButton({ pending, onClick, children }: { readonly pending: boolean; readonly onClick: () => void; readonly children: string }) {
  return (
    <Button size="small" disabled={pending} onClick={onClick}>
      {pending ? <Loader2 aria-hidden="true" className="size-3.5 animate-spin" /> : null}
      {children}
    </Button>
  )
}

function Waiting({ copy, children }: { readonly copy: string; readonly children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 px-4 py-2 text-body">
      <StatusPill status="attention" label={WAITING_ON_YOU} />
      <span className="min-w-0 wrap-anywhere text-foreground">{copy}</span>
      {children}
    </div>
  )
}

interface UpcomingProps {
  readonly repoId: RepoId
  readonly status: ReleaseStatus
  readonly now: Date
  readonly pending: boolean
  readonly onCut: () => void
  readonly onRun: (request: RunStep) => void
}

function Upcoming({ repoId, status, now, pending, onCut, onRun }: UpcomingProps) {
  const phase = status.phase
  switch (phase.kind) {
    case 'off':
    case 'single-branch':
    case 'misconfigured':
      return <p className="px-4 py-2 text-small text-muted-foreground">{mutedLine(phase.kind)}</p>
    case 'nothing-to-release':
      return <EmptyState icon={Tag} message={noMergedPrsCopy(status.integration, status.sinceTag)} className="px-4" />
    case 'idle':
      return <MergedPrs status={status} pending={pending} onCut={onCut} now={now} />

    case 'bumped':
      return (
        <div className="flex flex-wrap items-center gap-3 px-4 py-2 text-body">
          <span className="min-w-0 wrap-anywhere text-foreground">{bumpedCopy(status.integration, phase.version)}</span>
          <PendingButton pending={pending} onClick={() => onRun({ step: 'open', version: phase.version })}>
            {OPEN_RELEASE_PR}
          </PendingButton>
        </div>
      )
    case 'waiting-bump':
      return (
        <Waiting copy={WAITING_BUMP_COPY}>
          {phase.bumpPr === null ? (
            <PendingButton pending={pending} onClick={() => onRun({ step: 'open', version: phase.version })}>
              {OPEN_BUMP_PR}
            </PendingButton>
          ) : (
            <PrLink href={phase.bumpPr.url} label={OPEN_BUMP_PR} />
          )}
          {phase.releasePr === null ? (
            <PendingButton pending={pending} onClick={() => onRun({ step: 'open', version: phase.version })}>
              {OPEN_RELEASE_PR}
            </PendingButton>
          ) : (
            <PrLink href={phase.releasePr.url} label={OPEN_RELEASE_PR} />
          )}
        </Waiting>
      )
    case 'waiting-merge':
      return (
        <Waiting copy={waitingMergeCopy(phase.releasePr, phase.version)}>
          <PrLink href={phase.releasePr.url} label={OPEN_PR} />
        </Waiting>
      )
    case 'ready-to-publish': {
      if (status.prePublish?.kind === 'failed' && status.production !== null) {
        return <PrePublishBlocked version={phase.version} production={status.production} commit={status.prePublish.commit} failures={status.prePublish.failures} />
      }
      const plain = <PublishCard key={phase.version} status={status} version={phase.version} tagged={phase.tagged} pending={pending} onPublish={(notes) => onRun({ step: 'publish', version: phase.version, notes })} />
      return status.notesGuide === null ? plain : <GuidedPublish key={phase.version} repoId={repoId} status={status} version={phase.version} notesGuide={status.notesGuide} fallback={plain} />
    }
    case 'abandoned':
      return (
        <div className="px-4 py-2">
          <ErrorBanner message={abandonedCopy(phase.releasePr, phase.version)} />
        </div>
      )
    case 'conflict':
      return (
        <div className="px-4 py-2">
          <ErrorBanner message={conflictCopy(phase.branches)} />
        </div>
      )
  }
}

function ReleaseRow({ release, repoId, now, rowProps }: { readonly release: ReleaseInfo; readonly repoId: RepoId; readonly now: Date; readonly rowProps: RowProps }) {
  return (
    <div data-slot="release-row" data-release={releaseKey(repoId, release.tagName)} {...rowProps} className={`flex min-h-9 flex-wrap items-center gap-x-2 gap-y-1 px-4 py-1 text-body ${rowProps.className}`}>
      <span title={release.tagName} className="min-w-20 max-w-48 shrink-0 truncate font-mono text-foreground">{release.tagName}</span>
      <span title={release.name ?? undefined} className="min-w-24 flex-1 truncate text-foreground-secondary">{release.name}</span>
      {release.isLatest ? <span className="shrink-0 rounded-full bg-muted px-1.5 text-meta font-medium text-foreground-secondary">{LATEST_TAG}</span> : null}
      {release.isPrerelease ? <span className="shrink-0 rounded-full bg-muted px-1.5 text-meta font-medium text-foreground-secondary">{PRERELEASE_TAG}</span> : null}
      {release.publishedAt !== null ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="shrink-0 text-meta text-muted-foreground">{formatAgoSince(release.publishedAt, now)}</span>
          </TooltipTrigger>
          <TooltipContent>{exactTime(release.publishedAt)}</TooltipContent>
        </Tooltip>
      ) : null}
      <IconButton label={OPEN_ON_GITHUB} onClick={() => window.open(release.url, '_blank', 'noreferrer')}>
        <ExternalLink aria-hidden="true" className="size-3.5" />
      </IconButton>
    </div>
  )
}

interface ReleaseGroupProps {
  readonly group: ReleaseGroupView
  readonly now: Date
  readonly rowProps: (key: string) => RowProps
}

export function ReleaseGroup({ group, now, rowProps }: ReleaseGroupProps) {
  const [cutting, setCutting] = useState(false)
  const run = useActionMutation('release.run', {
    toast: {
      id: (input) => `release:${input.repoId}`,
      pending: (input) => (input.step === 'open' ? OPENING_PENDING : publishingPending(input.version)),
      result: (output, input) => releaseToast(input.version, group.status.integration, output),
    },
    invalidates: ['release.status'],
  })

  return (
    <div>
      <Upcoming repoId={group.repoId} status={group.status} now={now} pending={run.pending} onCut={() => setCutting(true)} onRun={(request) => void run.perform({ repoId: group.repoId, ...request })} />
      <p className="px-4 pt-3 text-meta font-medium text-muted-foreground">{PREVIOUS_RELEASES}</p>
      {group.status.releases.length === 0 ? (
        <EmptyState icon={Tag} message={NO_RELEASES} data-slot="releases-empty" className="px-4" />
      ) : (
        group.status.releases.map((release) => <ReleaseRow key={release.tagName} release={release} repoId={group.repoId} now={now} rowProps={rowProps(releaseKey(group.repoId, release.tagName))} />)
      )}
      <CutDialog open={cutting} status={group.status} onCancel={() => setCutting(false)} onConfirm={(version) => void run.perform({ repoId: group.repoId, step: 'open', version })} />
    </div>
  )
}
