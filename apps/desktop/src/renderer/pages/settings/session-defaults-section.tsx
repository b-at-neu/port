// Settings → General → Sessions: the app-owned session limit and the default model and permission mode for a new session.
import { LimitStepper } from '@/renderer/components/limit-stepper'
import { SettingsRow } from '@/renderer/components/settings-section'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/renderer/components/ui/select'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { useIpcQuery } from '@/renderer/data/query'
import {
  cardReadError,
  MODE_HELPER,
  MODE_LABEL,
  MODE_ROW_LABEL,
  MODEL_HELPER,
  MODEL_LABEL,
  MODEL_ROW_LABEL,
  SESSION_LIMIT_LABEL,
  SESSION_LIMIT_SUBJECT,
  SESSIONS_SUBJECT,
  SESSIONS_TITLE,
} from '@/renderer/pages/settings/copy'
import { QuerySection } from '@/renderer/pages/settings/query-section'
import { capacityLine } from '@/renderer/session/rail-model'
import { SESSION_MODELS, SESSION_PERMISSION_MODES } from '@/types/hosting'
import type { SessionModel, SessionPermissionMode } from '@/types/hosting'
import { isRunningSession } from '@/utils/stage/live'

function SessionLimitRow() {
  const capacity = useIpcQuery('session.capacity')
  const sessions = useIpcQuery('session.list')
  const setCapacity = useActionMutation('session.capacitySet', { invalidates: ['session.capacity'] })
  const open = (sessions.data ?? []).filter((s) => isRunningSession(s.phase)).length

  if (capacity.status === 'pending') return <Skeleton className="h-11 w-full" />
  if (capacity.status === 'error') return <SettingsRow label={SESSION_LIMIT_LABEL} helper={cardReadError(SESSION_LIMIT_SUBJECT)} />
  return (
    <SettingsRow label={SESSION_LIMIT_LABEL} helper={capacityLine(open, capacity.data.limit)}>
      <LimitStepper value={capacity.data.limit} min={1} max={capacity.data.ceiling} label={SESSION_LIMIT_LABEL} disabled={setCapacity.pending} onChange={(next) => void setCapacity.perform({ limit: next })} />
    </SettingsRow>
  )
}

export function SessionDefaultsSection() {
  const query = useIpcQuery('session.defaults')
  const save = useActionMutation('session.defaultsSet', { invalidates: ['session.defaults'] })

  return (
    <QuerySection
      title={SESSIONS_TITLE}
      query={query}
      errorMessage={cardReadError(SESSIONS_SUBJECT)}
      loading={
        <>
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </>
      }
    >
      {(defaults) => (
        <>
          <SessionLimitRow />
          <SettingsRow label={MODEL_ROW_LABEL} labelId="session-model-label" helper={MODEL_HELPER}>
            <Select value={defaults.model ?? 'default'} disabled={save.pending} onValueChange={(value) => void save.perform({ ...defaults, model: value === 'default' ? null : (value as SessionModel) })}>
              <SelectTrigger className="w-48" aria-labelledby="session-model-label">
                <SelectValue>{MODEL_LABEL[defaults.model ?? 'default']}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="default">{MODEL_LABEL.default}</SelectItem>
                {SESSION_MODELS.map((model) => (
                  <SelectItem key={model} value={model}>
                    {MODEL_LABEL[model]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </SettingsRow>
          <SettingsRow label={MODE_ROW_LABEL} labelId="session-mode-label" helper={MODE_HELPER[defaults.permissionMode]}>
            <Select value={defaults.permissionMode} disabled={save.pending} onValueChange={(value) => void save.perform({ ...defaults, permissionMode: value as SessionPermissionMode })}>
              <SelectTrigger className="w-48" aria-labelledby="session-mode-label">
                <SelectValue>{MODE_LABEL[defaults.permissionMode]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {SESSION_PERMISSION_MODES.map((mode) => (
                  <SelectItem key={mode} value={mode}>
                    {MODE_LABEL[mode]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </SettingsRow>
        </>
      )}
    </QuerySection>
  )
}
