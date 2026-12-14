// Two switches over `notify:prefs` — which OS notifications port may show while its window is unfocused.
import { SettingsRow } from '@/renderer/components/settings-section'
import { Skeleton } from '@/renderer/components/ui/skeleton'
import { Switch } from '@/renderer/components/ui/switch'
import { useActionMutation } from '@/renderer/actions/use-action-mutation'
import { useIpcQuery } from '@/renderer/data/query'
import { cardReadError, NOTIFICATION_HELPER, NOTIFICATION_ROWS, NOTIFICATIONS_SUBJECT, NOTIFICATIONS_TITLE } from '@/renderer/pages/settings/copy'
import { QuerySection } from '@/renderer/pages/settings/query-section'
import type { NotificationPrefs } from '@/types/settings'

const KEYS = ['needsYou', 'sessions'] as const satisfies readonly (keyof NotificationPrefs)[]

export function NotificationsSection() {
  const query = useIpcQuery('notify.prefs')
  const save = useActionMutation('notify.prefsSet', { invalidates: ['notify.prefs'] })

  return (
    <QuerySection
      title={NOTIFICATIONS_TITLE}
      query={query}
      errorMessage={cardReadError(NOTIFICATIONS_SUBJECT)}
      loading={
        <>
          <Skeleton className="h-6 w-full" />
          <Skeleton className="h-6 w-full" />
        </>
      }
    >
      {(prefs) =>
        KEYS.map((key) => (
          <SettingsRow key={key} label={NOTIFICATION_ROWS[key]} labelId={`notify-${key}-label`} helper={NOTIFICATION_HELPER[key]}>
            <Switch aria-labelledby={`notify-${key}-label`} checked={prefs[key]} disabled={save.pending} onCheckedChange={(checked) => void save.perform({ ...prefs, [key]: checked })} />
          </SettingsRow>
        ))
      }
    </QuerySection>
  )
}
