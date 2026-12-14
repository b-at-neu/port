// The Usage Data section: the on/off switch and what port collects, derived from the telemetry catalog.
import { Copy } from 'lucide-react'
import { toast } from 'sonner'
import { IconButton } from '@/renderer/components/icon-button'
import { SettingsRow } from '@/renderer/components/settings-section'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { Switch } from '@/renderer/components/ui/switch'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { useIpcQuery } from '@/renderer/data/query'
import { cardReadError } from '@/renderer/pages/settings/copy'
import { QuerySection } from '@/renderer/pages/settings/query-section'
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
    if (view === 'never') return <p className="py-3 text-body text-foreground-secondary">{TELEMETRY_NEVER_SENDS}</p>
    return (
      <SettingsRow label={TELEMETRY_SWITCH_LABEL} labelId="telemetry-switch-label" helper={view === 'unreadable' ? <span className="text-attention-dot">{TELEMETRY_UNREADABLE}</span> : TELEMETRY_SWITCH_HELPER}>
        <Switch aria-labelledby="telemetry-switch-label" checked={view === 'on'} disabled={save.pending} onCheckedChange={(checked) => void save.perform({ enabled: checked })} />
      </SettingsRow>
    )
  }

  return (
    <QuerySection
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
        <div data-slot="telemetry-card" className="flex flex-col">
          {control(state)}
          <SettingsRow
            label={TELEMETRY_SENT_LABEL}
            helper={
              <>
                <span className="block text-body text-foreground-secondary">
                  {GROUPS.map((group) => (
                    <span key={group} className="block">
                      {GROUP_SUMMARY[group]}
                    </span>
                  ))}
                </span>
                {TELEMETRY_EVERY_EVENT}
              </>
            }
          />
          <SettingsRow label={TELEMETRY_NEVER_LABEL} helper={TELEMETRY_NEVER_LIST} />
          <SettingsRow label={INSTALL_ID_LABEL}>
            {state.installId === null ? (
              <span className="text-small text-muted-foreground">{INSTALL_ID_NONE}</span>
            ) : (
              <>
                <code className="font-mono text-small text-foreground-secondary">{state.installId}</code>
                <IconButton label={INSTALL_ID_COPY} onClick={() => void copyInstallId(state.installId ?? '')}>
                  <Copy className="size-3.5" aria-hidden="true" />
                </IconButton>
              </>
            )}
          </SettingsRow>
          <SettingsRow
            label={
              <span className="flex items-center gap-3 text-small">
                <a href={state.privacyUrl} target="_blank" rel="noreferrer" className="text-foreground underline">
                  {PRIVACY_LINK}
                </a>
                <a href={state.termsUrl} target="_blank" rel="noreferrer" className="text-foreground underline">
                  {TERMS_LINK}
                </a>
              </span>
            }
          />
        </div>
      )}
    </QuerySection>
  )
}
