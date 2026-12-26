// The port app SettingsSection inside a ready repository entry.
import { useQueryClient } from '@tanstack/react-query'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { Button } from '@/renderer/components/ui/button'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { SettingsSection } from '@/renderer/components/settings-section'
import { StatusPill } from '@/renderer/components/status-pill'
import { ipcQueryOptions, useIpcQuery } from '@/renderer/data/query'
import { formatAgoSince } from '@/renderer/lib/time'
import { appInstallView } from '@/renderer/pages/repositories/app-model'
import type { AppInstallView } from '@/renderer/pages/repositories/app-model'
import {
  PORT_APP_SECTION_TITLE,
  PORT_APP_CHECK_AGAIN,
  PORT_APP_INSTALL,
  PORT_APP_INSTALL_DISABLED_TOOLTIP,
  PORT_APP_INVOKE_ERROR,
  PORT_APP_ORG_NOTE,
  portAppCheckedLine,
} from '@/renderer/pages/repositories/copy'
import type { RepoId } from '@/utils/repos'

function InstallButton({ installUrl }: { readonly installUrl: string | null }) {
  if (installUrl !== null) {
    return (
      <Button variant="outline" size="small" className="self-start" asChild>
        <a href={installUrl} target="_blank" rel="noopener noreferrer">
          {PORT_APP_INSTALL}
        </a>
      </Button>
    )
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className="inline-block self-start">
          <Button variant="outline" size="small" disabled>
            {PORT_APP_INSTALL}
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent>{PORT_APP_INSTALL_DISABLED_TOOLTIP}</TooltipContent>
    </Tooltip>
  )
}

function AppStatusView({ view, checkedAt, onCheckAgain }: { readonly view: AppInstallView; readonly checkedAt: Date; readonly onCheckAgain: () => void }) {
  if (view.banner !== null) {
    return <ErrorBanner tone="attention" message={view.banner} action={{ label: PORT_APP_CHECK_AGAIN, onClick: onCheckAgain }} />
  }
  return (
    <div className="flex flex-col gap-2">
      {view.pill !== null ? (
        <div className="flex items-center gap-2">
          <StatusPill status={view.pill.status} label={view.pill.label} />
          {view.pill.status === 'success' ? <span className="text-small text-muted-foreground">{portAppCheckedLine(formatAgoSince(checkedAt.toISOString(), new Date()))}</span> : null}
        </div>
      ) : null}
      {view.line !== null ? <p className="text-small text-foreground">{view.line}</p> : null}
      {view.action === 'install' ? <InstallButton installUrl={view.installUrl} /> : null}
      {view.note ? <p className="text-small text-muted-foreground">{PORT_APP_ORG_NOTE}</p> : null}
    </div>
  )
}

interface AppSectionProps {
  readonly repoId: RepoId
}

export function AppSection({ repoId }: AppSectionProps) {
  const query = useIpcQuery('auth.appInstall', { repoId })

  const queryClient = useQueryClient()
  const refresh = useActionMutation('board.refresh', {
    onResult: (fresh) => queryClient.setQueryData(ipcQueryOptions('board.snapshot').queryKey, fresh),
  })

  // The probe only updates this section; the board re-read is what lifts the repository's pause.
  const checkAgain = () => void query.refetch().then(() => refresh.request({ repoId, source: 'github' }))

  return (
    <SettingsSection
      title={PORT_APP_SECTION_TITLE}
      actions={
        <Button variant="ghost" size="small" disabled={query.isFetching || refresh.pending} onClick={checkAgain}>
          {PORT_APP_CHECK_AGAIN}
        </Button>
      }
    >
      {query.status === 'pending' ? (
        <Skeleton className="h-6 w-full" />
      ) : query.data === undefined ? (
        <ErrorBanner message={PORT_APP_INVOKE_ERROR} action={{ label: PORT_APP_CHECK_AGAIN, onClick: checkAgain }} />
      ) : (
        <AppStatusView view={appInstallView(query.data)} checkedAt={new Date(query.dataUpdatedAt)} onCheckAgain={checkAgain} />
      )}
    </SettingsSection>
  )
}
