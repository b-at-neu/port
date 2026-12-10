// The one React root — sidebar, the routed main area, the app-wide dialogs, the toaster.
import { Outlet } from '@tanstack/react-router'
import { Sidebar } from '@/renderer/app/sidebar'
import { HeldGate } from '@/renderer/app/held-gate'
import { TelemetryNotice } from '@/renderer/app/telemetry-notice'
import { CommandPalette } from '@/renderer/app/palette'
import { Toaster } from '@/renderer/components/ui/sonner'
import { GateDialog } from '@/renderer/actions/gate/dialog'
import { DecisionDialog } from '@/renderer/actions/decision/dialog'
import { PermissionDialog } from '@/renderer/session/permission/dialog'
import { NewSessionDialog } from '@/renderer/session/new-session-dialog'

export function ShellLayout() {
  return (
    <>
      <Sidebar />
      <main id="main-area" className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-auto">
        <HeldGate>
          <Outlet />
        </HeldGate>
      </main>
      <CommandPalette />
      <GateDialog />
      <DecisionDialog />
      <PermissionDialog />
      <NewSessionDialog />
      <TelemetryNotice />
      <Toaster />
    </>
  )
}
