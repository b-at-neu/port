// Pure: the line diff an Edit, MultiEdit or Write request would make, and worktree-relative paths. No DOM.
import type { DiffHunk, DiffLine, FileDiff } from '@/utils/sessions/transcript'

type Input = Readonly<Record<string, unknown>>

function slashed(path: string): string {
  return path.replaceAll('\\', '/')
}

/** A path under the root loses the root prefix; any other path is returned unchanged so an edit outside the worktree shows in full. */
export function relativeToRoot(root: string, path: string): string {
  const base = slashed(root).replace(/\/+$/, '')
  const target = slashed(path)
  if (target === base) return '.'
  return target.startsWith(`${base}/`) ? target.slice(base.length + 1) : path
}

function linesOf(text: string): string[] {
  const lines = text.split(/\r?\n/)
  if (lines[lines.length - 1] === '') lines.pop()
  return lines
}

function hunkOf(removed: readonly string[], added: readonly string[]): DiffHunk {
  const lines: DiffLine[] = [
    ...removed.map((text): DiffLine => ({ sign: 'del', text: `-${text}` })),
    ...added.map((text): DiffLine => ({ sign: 'add', text: `+${text}` })),
  ]
  return { oldStart: 1, oldLines: removed.length, newStart: 1, newLines: added.length, lines }
}

function changeHunk(oldString: string, newString: string): DiffHunk | null {
  const before = linesOf(oldString)
  const after = linesOf(newString)
  let prefix = 0
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) prefix += 1
  let suffix = 0
  while (suffix < before.length - prefix && suffix < after.length - prefix && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix += 1
  const removed = before.slice(prefix, before.length - suffix)
  const added = after.slice(prefix, after.length - suffix)
  return removed.length === 0 && added.length === 0 ? null : hunkOf(removed, added)
}

function diffOf(path: string, hunks: readonly DiffHunk[]): FileDiff {
  return {
    path,
    isNewFile: false,
    additions: hunks.reduce((sum, hunk) => sum + hunk.newLines, 0),
    deletions: hunks.reduce((sum, hunk) => sum + hunk.oldLines, 0),
    hunks,
  }
}

function stringField(input: Input, key: string): string | null {
  const value = input[key]
  return typeof value === 'string' ? value : null
}

function editHunks(input: Input): DiffHunk[] | null {
  const oldString = stringField(input, 'old_string')
  const newString = stringField(input, 'new_string')
  if (oldString === null || newString === null) return null
  const hunk = changeHunk(oldString, newString)
  return hunk === null ? null : [hunk]
}

function multiEditHunks(input: Input): DiffHunk[] | null {
  const edits = input['edits']
  if (!Array.isArray(edits)) return null
  const hunks: DiffHunk[] = []
  for (const edit of edits as unknown[]) {
    if (typeof edit !== 'object' || edit === null) return null
    const oldString = stringField(edit as Input, 'old_string')
    const newString = stringField(edit as Input, 'new_string')
    if (oldString === null || newString === null) return null
    const hunk = changeHunk(oldString, newString)
    if (hunk !== null) hunks.push(hunk)
  }
  return hunks.length === 0 ? null : hunks
}

function writeHunks(input: Input): DiffHunk[] | null {
  const content = stringField(input, 'content')
  if (content === null) return null
  const added = linesOf(content)
  return added.length === 0 ? [] : [hunkOf([], added)]
}

/** `null` for any other tool, a missing or non-string field, or an edit that changes nothing. */
export function editDiffOf(toolName: string, input: Input, root: string): FileDiff | null {
  const file = stringField(input, 'file_path')
  if (file === null) return null
  let hunks: DiffHunk[] | null
  if (toolName === 'Edit') hunks = editHunks(input)
  else if (toolName === 'MultiEdit') hunks = multiEditHunks(input)
  else if (toolName === 'Write') hunks = writeHunks(input)
  else return null
  return hunks === null ? null : diffOf(relativeToRoot(root, file), hunks)
}
