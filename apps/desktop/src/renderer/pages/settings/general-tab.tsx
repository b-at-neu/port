// Settings → General: theme, notification preferences, keyboard shortcuts.
import { NotificationsSection } from '@/renderer/pages/settings/notifications-section'
import { ShortcutsSection } from '@/renderer/pages/settings/shortcuts-section'
import { TelemetrySection } from '@/renderer/pages/settings/telemetry-section'
import { ThemeSection } from '@/renderer/pages/settings/theme-section'

export function GeneralTab() {
  return (
    <>
      <ThemeSection />
      <NotificationsSection />
      <TelemetrySection />
      <ShortcutsSection />
    </>
  )
}
