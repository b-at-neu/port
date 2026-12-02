// Every string the grouped conversation rows show.
import type { ToolGroupKind } from '@/types/components'

export const RUNNING = 'Running'
export const NEW_FILE = 'New file'

export function groupTitle(kind: ToolGroupKind, count: number): string {
  switch (kind) {
    case 'read':
      return `Read ${String(count)} files`
    case 'search':
      return `Ran ${String(count)} searches`
    case 'command':
      return `Ran ${String(count)} commands`
    case 'web':
      return `Ran ${String(count)} web lookups`
    default:
      return `${kind.slice('tool:'.length)} · ${String(count)} calls`
  }
}

export function editCountsLabel(additions: number, deletions: number): string {
  return `${String(additions)} lines added, ${String(deletions)} removed`
}

export function moreCount(count: number): string {
  return `+${String(count)}`
}
