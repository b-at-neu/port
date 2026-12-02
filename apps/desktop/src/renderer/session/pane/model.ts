// Pure tab list and search mapping for the session pane — no DOM, no IPC.
import { Activity, FolderGit, ListChecks } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { SessionPaneTab } from '@/types/router'
import { PANE_ACTIVITY_LABEL, PANE_CHECKS_LABEL, PANE_FILES_LABEL } from '@/renderer/session/pane/copy'

export interface PaneTab {
  readonly key: SessionPaneTab
  readonly label: string
  readonly icon: LucideIcon
  /** `null` hides the count chip. */
  readonly count: number | null
}

export const PANE_TABS: readonly PaneTab[] = [
  { key: 'activity', label: PANE_ACTIVITY_LABEL, icon: Activity, count: null },
  { key: 'files', label: PANE_FILES_LABEL, icon: FolderGit, count: null },
  { key: 'checks', label: PANE_CHECKS_LABEL, icon: ListChecks, count: null },
]
