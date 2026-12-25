// Pure `GhStatus → pill, body` for the Settings screen.
import type { GhStatus } from '@/types/gh'
import type { PillStatus } from '@/types/components'

interface GhStatusModel {
  readonly pillStatus: PillStatus
  readonly pillLabel: string
  readonly body: string
}

export function ghStatusModel(status: GhStatus): GhStatusModel {
  switch (status.kind) {
    case 'present':
      return { pillStatus: 'success', pillLabel: 'Installed', body: 'The GitHub CLI is installed.' }
    case 'missing':
      return { pillStatus: 'danger', pillLabel: 'Not installed', body: "gh isn't on your PATH. Install the GitHub CLI, then check again." }
    case 'unknown':
      return { pillStatus: 'idle', pillLabel: "Couldn't check", body: `Running \`gh --version\` failed: ${status.message}` }
  }
}
