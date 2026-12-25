// The port app SettingsSection inside a ready repository entry.
import { Button } from '@/renderer/components/ui/button'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/renderer/components/ui/tooltip'
import { ErrorBanner } from '@/renderer/components/error-banner'
import { StatusPill } from '@/renderer/components/status-pill'
import { useIpcQuery } from '@/renderer/data/query'
import { appInstallView } from '@/renderer/pages/repositories/app-model'
import type { AppInstallView } from '@/renderer/pages/repositories/app-model'
import {
  PORT_APP_SECTION_TITLE,
  PORT_APP_CHECK_AGAIN,
  PORT_APP_INSTALL,
  PORT_APP_INSTALL_DISABLED_TOOLTIP,
  PORT_APP_ORG_NOTE,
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

function AppStatusView({ view, onCheckAgain }: { readonly view: AppInstallView; readonly onCheckAgain: () => void }) {
  if (view.banner !== null) {
    return <ErrorBanner tone="attention" message={view.banner} action={{ label: PORT_APP_CHECK_AGAIN, onClick: onCheckAgain }} />
  }
  return (
    <div className="flex flex-col gap-2">
      {view.pill !== null ? (
        <div className="flex items-center gap-2">
          <StatusPill status={view.pill.status} label={view.pill.label} />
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

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <h3 className="text-small font-medium text-foreground">{PORT_APP_SECTION_TITLE}</h3>
        <Button variant="ghost" size="small" disabled={query.isFetching} onClick={() => void query.refetch()}>
          {PORT_APP_CHECK_AGAIN}
        </Button>
      </div>
      {query.status === 'pending' ? (
        <Skeleton className="h-6 w-full" />
      ) : query.data !== undefined ? (
        <AppStatusView view={appInstallView(query.data)} onCheckAgain={() => void query.refetch()} />
      ) : null}
    </section>
  )
}
