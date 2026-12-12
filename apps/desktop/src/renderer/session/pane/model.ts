// Pure tab list and search mapping for the session pane — no DOM, no IPC.
import { Activity, FolderGit, ListChecks } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { SessionPaneTab } from '@/types/router'
import { PANE_ACTIVITY_LABEL, PANE_CHECKS_LABEL, PANE_FILES_LABEL } from '@/renderer/session/pane/copy'

export interface PaneTab {
  readonly key: SessionPaneTab
  readonly label: string
  readonly icon: LucideIcon
}

/** The chip beside a tab's label; `null` hides it. */
export type TabCount = { readonly text: string; readonly tone: 'default' | 'danger' } | null

export const PANE_TABS: readonly PaneTab[] = [
  { key: 'activity', label: PANE_ACTIVITY_LABEL, icon: Activity },
  { key: 'files', label: PANE_FILES_LABEL, icon: FolderGit },
  { key: 'checks', label: PANE_CHECKS_LABEL, icon: ListChecks },
]
