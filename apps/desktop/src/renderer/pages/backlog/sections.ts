// Pure Backlog section logic — which rows keyboard navigation can reach.
import { epicBodyEntries } from '@/renderer/pages/backlog/epics'
import { rowKey } from '@/renderer/pipeline/row-key'
import type { BacklogEpicGroup, BacklogGroupView, BacklogRowView } from '@/types/backlog'

function epicRows(group: BacklogEpicGroup, collapsedEpics: ReadonlySet<string>): BacklogRowView[] {
  const { epic, unplaced } = group
  if (collapsedEpics.has(rowKey(epic.repoId, epic.number))) return [epic]
  const body = epicBodyEntries(group).flatMap((entry) => (entry.kind === 'wave' ? entry.wave.rows : epicRows(entry.group, collapsedEpics)))
  return [epic, ...body, ...unplaced]
}

export function navigableRows(groups: readonly BacklogGroupView[], collapsedEpics: ReadonlySet<string>): BacklogRowView[] {
  return groups.flatMap((group) => {
    if (group.kind !== 'loaded') return []
    return group.layout.entries.flatMap((entry) => (entry.kind === 'row' ? [entry.row] : epicRows(entry.group, collapsedEpics)))
  })
}
