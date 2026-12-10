// The Usage data card: the on/off switch and what port collects, derived from the telemetry catalog.
import { Copy } from 'lucide-react'
import { toast } from 'sonner'
import { IconButton } from '@/renderer/components/icon-button'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { Switch } from '@/renderer/components/ui/switch'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { useIpcQuery } from '@/renderer/data/query'
import { cardReadError } from '@/renderer/pages/settings/copy'
import { QueryCard } from '@/renderer/pages/settings/query-card'
import {
  GROUP_SUMMARY,
  INSTALL_ID_COPIED,
  INSTALL_ID_COPY,
  INSTALL_ID_COPY_FAILED,
  INSTALL_ID_LABEL,
  INSTALL_ID_NONE,
  PRIVACY_LINK,
  TELEMETRY_EVERY_EVENT,
  TELEMETRY_NEVER_LABEL,
  TELEMETRY_NEVER_LIST,
  TELEMETRY_NEVER_SENDS,
  TELEMETRY_SENT_LABEL,
  TELEMETRY_SUBJECT,
  TELEMETRY_SWITCH_HELPER,
  TELEMETRY_SWITCH_LABEL,
  TELEMETRY_TITLE,
  TELEMETRY_UNREADABLE,
  TERMS_LINK,
  switchToast,
} from '@/renderer/pages/settings/telemetry-copy'
import { cardView, collectedGroups } from '@/renderer/pages/settings/telemetry-model'
import { CATALOG } from '@/utils/telemetry/catalog'
import type { TelemetryState } from '@/types/telemetry'

const GROUPS = collectedGroups(CATALOG)

async function copyInstallId(installId: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(installId)
    toast(INSTALL_ID_COPIED)
  } catch (error) {
    console.error('Failed to copy the install ID', error)
    toast(INSTALL_ID_COPY_FAILED)
  }
}

export function TelemetrySection() {
  const query = useIpcQuery('telemetry.state')
  const save = useActionMutation('telemetry.consentSet', { invalidates: ['telemetry.state'], toast: { result: (result) => switchToast(result) } })

  function control(state: TelemetryState) {
    const view = cardView(state)
    if (view === 'never') return <p className="text-body text-foreground-secondary">{TELEMETRY_NEVER_SENDS}</p>
    return (
      <>
        <div className="flex min-h-9 items-center justify-between gap-3">
          <span id="telemetry-switch-label" className="text-body text-foreground">
            {TELEMETRY_SWITCH_LABEL}
          </span>
          <Switch aria-labelledby="telemetry-switch-label" checked={view === 'on'} disabled={save.pending} onCheckedChange={(checked) => void save.perform({ enabled: checked })} />
        </div>
        {view === 'unreadable' ? <p className="text-small text-attention-dot">{TELEMETRY_UNREADABLE}</p> : <p className="text-small text-muted-foreground">{TELEMETRY_SWITCH_HELPER}</p>}
      </>
    )
  }

  return (
    <QueryCard
      title={TELEMETRY_TITLE}
      query={query}
      errorMessage={cardReadError(TELEMETRY_SUBJECT)}
      loading={
        <>
          <Skeleton className="h-6 w-full" />
          <Skeleton className="h-6 w-full" />
          <Skeleton className="h-6 w-full" />
        </>
      }
    >
      {(state) => (
        <div data-slot="telemetry-card" className="flex flex-col gap-3">
          {control(state)}
          <div className="flex flex-col gap-1">
            <span className="text-small font-medium text-foreground">{TELEMETRY_SENT_LABEL}</span>
            <ul className="flex flex-col gap-0.5 text-body text-foreground-secondary">
              {GROUPS.map((group) => (
                <li key={group}>{GROUP_SUMMARY[group]}</li>
              ))}
            </ul>
            <p className="text-small text-muted-foreground">{TELEMETRY_EVERY_EVENT}</p>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-small font-medium text-foreground">{TELEMETRY_NEVER_LABEL}</span>
            <p className="text-body text-foreground-secondary">{TELEMETRY_NEVER_LIST}</p>
          </div>
          <div className="flex min-h-9 items-center justify-between gap-3">
            <span className="text-body text-foreground">{INSTALL_ID_LABEL}</span>
            {state.installId === null ? (
              <span className="text-small text-muted-foreground">{INSTALL_ID_NONE}</span>
            ) : (
              <span className="flex items-center gap-1">
                <code className="font-mono text-small text-foreground-secondary">{state.installId}</code>
                <IconButton label={INSTALL_ID_COPY} onClick={() => void copyInstallId(state.installId ?? '')}>
                  <Copy className="size-3.5" aria-hidden="true" />
                </IconButton>
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 text-small">
            <a href={state.privacyUrl} target="_blank" rel="noreferrer" className="text-foreground underline">
              {PRIVACY_LINK}
            </a>
            <a href={state.termsUrl} target="_blank" rel="noreferrer" className="text-foreground underline">
              {TERMS_LINK}
            </a>
          </div>
        </div>
      )}
    </QueryCard>
  )
}
