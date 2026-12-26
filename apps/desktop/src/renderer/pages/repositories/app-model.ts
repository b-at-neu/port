// Pure view model for the port app section — one branch per AppInstallStatus, no React or data hooks.
import type { PillStatus } from '@/types/components'
import type { AppInstallStatus } from '@/types/token'

export interface AppInstallView {
  readonly pill: { readonly status: PillStatus; readonly label: string } | null
  readonly line: string | null
  readonly action: 'install' | null
  readonly installUrl: string | null
  readonly note: boolean
  readonly banner: string | null
}

export function appInstallView(status: AppInstallStatus): AppInstallView {
  switch (status.kind) {
    case 'installed':
      return { pill: { status: 'success', label: 'Installed' }, line: null, action: null, installUrl: null, note: false, banner: null }

    case 'not-installed':
      return {
        pill: { status: 'danger', label: 'Not installed' },
        line: "The port GitHub App isn't installed on this repository, so its pipeline is paused.",
        action: 'install',
        installUrl: status.installUrl,
        note: true,
        banner: null,
      }

    case 'service-unreachable':
      return {
        pill: null,
        line: null,
        action: null,
        installUrl: null,
        note: false,
        banner: "port's token service is unreachable, so port can't check the install. Check your connection, then check again.",
      }

    case 'no-access':
      return {
        pill: { status: 'danger', label: 'No access' },
        line: 'Your GitHub account needs write access to this repository, so its pipeline is paused.',
        action: null,
        installUrl: null,
        note: false,
        banner: null,
      }

    case 'signed-out':
      return {
        pill: null,
        line: 'Sign in to GitHub under Connections to check the app.',
        action: null,
        installUrl: null,
        note: false,
        banner: null,
      }
  }
}
