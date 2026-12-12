// Pure: the Files tab's rows, totals and count from a `session.changes` read — no DOM, no IPC.
import type { FileDiff } from '@/utils/sessions/transcript'
import type { SessionChanges } from '@/types/workspace'

export interface FileRow {
  readonly path: string
  readonly kind: 'diff' | 'summary' | 'untracked' | 'binary'
  readonly additions: number
  readonly deletions: number
  readonly diff: FileDiff | null
}

export interface FilesView {
  readonly rows: readonly FileRow[]
  readonly count: number
  readonly additions: number
  readonly deletions: number
  readonly truncated: boolean
}

function byPath(a: { readonly path: string }, b: { readonly path: string }): number {
  return a.path.localeCompare(b.path)
}

export function filesViewOf(changes: Extract<SessionChanges, { readonly ok: true }>): FilesView {
  const counted: readonly FileRow[] = changes.truncated
    ? changes.summary.map((entry) => ({ path: entry.path, kind: 'summary', additions: entry.additions, deletions: entry.deletions, diff: null }))
    : changes.files.map((file) => ({ path: file.path, kind: 'diff', additions: file.additions, deletions: file.deletions, diff: file }))
  const sorted = [...counted].sort(byPath)
  const untracked: readonly FileRow[] = changes.untracked.map((path) => ({ path, kind: 'untracked', additions: 0, deletions: 0, diff: null }))
  const binary: readonly FileRow[] = changes.binary.map((path) => ({ path, kind: 'binary', additions: 0, deletions: 0, diff: null }))
  const rows = [...sorted, ...[...untracked].sort(byPath), ...[...binary].sort(byPath)]
  return {
    rows,
    count: rows.length,
    additions: sorted.reduce((sum, row) => sum + row.additions, 0),
    deletions: sorted.reduce((sum, row) => sum + row.deletions, 0),
    truncated: changes.truncated,
  }
}
