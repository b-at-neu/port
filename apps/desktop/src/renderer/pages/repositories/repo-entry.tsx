// One repository's collapsible entry in Settings › Repositories: header, read-only bar, banners, then its sections.
import { useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { ChevronDown, ChevronRight, Loader2 } from 'lucide-react'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { StatusPill } from '@/renderer/components/status-pill'
import { Button } from '@/renderer/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { useIpcQuery } from '@/renderer/data/query'
import { ROUTE_IDS } from '@/renderer/app/routes'
import { ConfigSections } from '@/renderer/pages/repositories/config-sections'
import { entryBanners, entryHeaderPill, bannerFor } from '@/renderer/pages/repositories/entry-model'
import type { BannerAction, EntryBanner } from '@/renderer/pages/repositories/entry-model'
import { entryToggleLabel, OPEN_CONFIG_FILE, openConfigFailureCopy, READ_ONLY_BAR, UPDATE_CONFIG } from '@/renderer/pages/repositories/copy'
import { repoHealth } from '@/renderer/pages/repositories/health-model'
import { LabelsSection } from '@/renderer/pages/repositories/labels-section'
import { LinearKeyDialog } from '@/renderer/pages/repositories/linear-key-dialog'
import { LinearSwitchDialog } from '@/renderer/pages/repositories/linear-switch-dialog'
import { MaintenanceSection } from '@/renderer/pages/repositories/maintenance-section'
import { repoName } from '@/renderer/pages/repositories/model'
import { AppSection } from '@/renderer/pages/repositories/app-section'
import { TrackerSection } from '@/renderer/pages/repositories/tracker-section'
import { UpgradeSection, useUpgrade } from '@/renderer/pages/repositories/upgrade-section'
import { isReadyRepo } from '@/utils/repos'
import type { PillStatus } from '@/types/components'
import type { RepositoryEntry } from '@/utils/repos'

interface RepoEntryProps {
  readonly entry: RepositoryEntry
  readonly runPill: { readonly status: PillStatus; readonly label: string }
  readonly collapsed: boolean
  readonly onToggle: () => void
}

type ReadyEntry = Extract<RepositoryEntry, { readonly status: 'ready' }>

function Banners({ banners, onAction }: { readonly banners: readonly EntryBanner[]; readonly onAction: (kind: BannerAction) => void }) {
  if (banners.length === 0) return null
  return (
    <div className="flex flex-col gap-2">
      {banners.map(({ key, tone, message, action }) => (
        <ErrorBanner key={key} tone={tone} message={message} action={action === undefined ? undefined : { label: action.label, onClick: () => onAction(action.kind) }} />
      ))}
    </div>
  )
}

interface ReadyBodyProps {
  readonly entry: ReadyEntry
  readonly onAction: (kind: BannerAction) => void
  readonly onOpenConfig: () => void
  readonly openingConfig: boolean
}

function ReadyBody({ entry, onAction, onOpenConfig, openingConfig }: ReadyBodyProps) {
  const { config } = entry
  const name = repoName(entry)
  const [keyOpen, setKeyOpen] = useState(false)
  const [switchOpen, setSwitchOpen] = useState(false)
  const snapshot = useIpcQuery('board.snapshot')
  const linearStatus = useIpcQuery('linear.status', undefined, { enabled: config.tracker === 'linear' })
  const keyMissing = config.tracker === 'linear' && linearStatus.data !== undefined && linearStatus.data.source === null
  const stackingWarning = repoHealth(config, entry.id, snapshot.data).stackingWarning
  const upgrade = useUpgrade(entry.id, config, entry.compatibility)
  const banners = entryBanners({ entry, name, keyMissing, stackingWarning })
  const showUpgrade = entry.compatibility !== undefined && (entry.compatibility.state === 'upgrade-available' || entry.compatibility.state === 'upgrade-required')

  function dispatch(kind: BannerAction): void {
    if (kind === 'add-key') setKeyOpen(true)
    else onAction(kind)
  }

  const updateButton = (
    <Button size="small" onClick={upgrade.request} disabled={upgrade.state.kind === 'disabled' || upgrade.pending}>
      {upgrade.pending ? <Loader2 aria-hidden="true" className="size-3.5 animate-spin" /> : null}
      {UPDATE_CONFIG}
    </Button>
  )

  return (
    <>
      <div data-slot="read-only-bar" className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-muted px-3 py-2 text-small text-muted-foreground">
        <span className="min-w-40 flex-1">{READ_ONLY_BAR}</span>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="small" disabled={openingConfig} onClick={onOpenConfig}>
            {OPEN_CONFIG_FILE}
          </Button>
          {upgrade.state.kind === 'disabled' ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <span tabIndex={0} className="inline-block">
                  {updateButton}
                </span>
              </TooltipTrigger>
              <TooltipContent>{upgrade.state.reason}</TooltipContent>
            </Tooltip>
          ) : (
            updateButton
          )}
        </div>
      </div>
      <Banners banners={banners} onAction={dispatch} />
      <TrackerSection config={config} repoId={entry.id} onSwitch={() => setSwitchOpen(true)} />
      <AppSection repoId={entry.id} />
      <ConfigSections config={config} repoId={entry.id} />
      <LabelsSection config={config} repoId={entry.id} />
      {showUpgrade && entry.compatibility !== undefined ? <UpgradeSection control={upgrade} compatibility={entry.compatibility} /> : null}
      <MaintenanceSection repoId={entry.id} name={name} path={entry.path} />
      {upgrade.confirmDialog}
      <LinearKeyDialog open={keyOpen} onOpenChange={setKeyOpen} />
      <LinearSwitchDialog open={switchOpen} onOpenChange={setSwitchOpen} config={config} repoId={entry.id} />
    </>
  )
}

function ProblemBody({ entry, onAction }: { readonly entry: Exclude<RepositoryEntry, ReadyEntry>; readonly onAction: (kind: BannerAction) => void }) {
  const banners = [...entryBanners({ entry, name: repoName(entry), keyMissing: false, stackingWarning: false }), bannerFor(entry.problem)]
  return (
    <>
      <Banners banners={banners} onAction={onAction} />
      <MaintenanceSection repoId={entry.id} name={repoName(entry)} path={entry.path} />
    </>
  )
}

export function RepoEntry({ entry, runPill, collapsed, onToggle }: RepoEntryProps) {
  const navigate = useNavigate()
  const name = repoName(entry)
  const pill = entryHeaderPill(entry, runPill)
  const openConfig = useActionMutation('repos.openConfig', {
    toast: { result: (result) => (result.ok ? null : { tone: 'error', title: openConfigFailureCopy(result), description: null, action: null, cancel: null }) },
  })

  function onAction(kind: BannerAction): void {
    if (kind === 'update-port') void navigate({ to: ROUTE_IDS.settings, search: { section: 'general' } })
    else if (kind === 'adopt') void navigate({ to: ROUTE_IDS.settingsRepo, params: { repoId: entry.id }, search: {} })
    else if (kind === 'open-config') openConfig.request({ id: entry.id })
  }

  return (
    <section data-slot="repo-entry" id={`repo-${entry.id}`} className="flex flex-col gap-4">
      <h2 className="flex items-center">
        <button type="button" onClick={onToggle} aria-expanded={!collapsed} aria-label={entryToggleLabel(name, collapsed)} className="flex min-w-0 flex-1 items-center gap-2 rounded-md py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {collapsed ? <ChevronRight aria-hidden="true" className="size-4 shrink-0" /> : <ChevronDown aria-hidden="true" className="size-4 shrink-0" />}
          <span title={name} className="min-w-0 truncate text-title font-semibold text-foreground">{name}</span>
          <StatusPill status={pill.status} label={pill.label} className="shrink-0" />
        </button>
      </h2>
      {collapsed ? null : isReadyRepo(entry) ? <ReadyBody entry={entry} onAction={onAction} onOpenConfig={() => openConfig.request({ id: entry.id })} openingConfig={openConfig.pending} /> : <ProblemBody entry={entry} onAction={onAction} />}
    </section>
  )
}
