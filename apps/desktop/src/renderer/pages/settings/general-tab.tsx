// Settings → General: appearance, notifications, sessions, updates and usage data.
import { NotificationsSection } from '@/renderer/pages/settings/notifications-section'
import { SessionDefaultsSection } from '@/renderer/pages/settings/session-defaults-section'
import { TelemetrySection } from '@/renderer/pages/settings/telemetry-section'
import { ThemeSection } from '@/renderer/pages/settings/theme-section'
import { UpdatesSection } from '@/renderer/pages/settings/updates-section'

export function GeneralTab() {
  return (
    <>
      <ThemeSection />
      <NotificationsSection />
      <SessionDefaultsSection />
      <UpdatesSection />
      <TelemetrySection />
    </>
  )
}
