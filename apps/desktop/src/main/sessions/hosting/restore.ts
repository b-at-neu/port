import type { PersistedOpenEntry } from '@/types/hosting-persistence'

// Pure restore-set bookkeeping. No I/O here; persist.ts owns the file, store.ts composes both.
import type { HostedSessionSnapshot } from '@/types/hosting'

import type { MintedRestorable } from '@/types/hosting'

/** Not `closing`/`ended`, and carrying a real `claudeSessionId` — a session without one cannot be resumed. `cwd` comes from `workspace.folder`, so a restore reopens the exact folder or worktree. A stage session (`stage !== null`) is never persisted — it belongs to this app's dispatch loop, never the operator restore banner. */
export function persistedOpen(handles: readonly HostedSessionSnapshot[]): readonly PersistedOpenEntry[] {
  const result: PersistedOpenEntry[] = []
  for (const handle of handles) {
    if (handle.phase === 'closing' || handle.phase === 'ended') continue
    if (handle.claudeSessionId === null) continue
    if (handle.stage !== null) continue
    result.push({ repoId: handle.repoId, claudeSessionId: handle.claudeSessionId, title: handle.title, startedAt: handle.startedAt, cwd: handle.workspace.folder, ...(handle.flow !== null ? { flow: handle.flow } : {}) })
  }
  return result
}

/** Assigns `restore-<n>` ids by position — called once, after `persistence.load()`. */
export function mintRestorable(entries: readonly PersistedOpenEntry[]): readonly MintedRestorable[] {
  return entries.map((entry, index) => ({ restoreId: `restore-${String(index + 1)}`, ...entry }))
}

/** Removes the restorable entry a live handle has just adopted, so the banner never offers it again. */
export function dropAdopted(restorable: readonly MintedRestorable[], claudeSessionId: string): readonly MintedRestorable[] {
  return restorable.filter((entry) => entry.claudeSessionId !== claudeSessionId)
}

interface NextPersistedParams {
  readonly limit: number
  readonly live: readonly PersistedOpenEntry[]
  readonly restorable: readonly MintedRestorable[]
}

/** The next write: the live set plus unadopted restorable entries, deduped by `claudeSessionId` with live winning. */
export function nextPersisted(params: NextPersistedParams): { readonly limit: number; readonly open: readonly PersistedOpenEntry[] } {
  const seen = new Set(params.live.map((entry) => entry.claudeSessionId))
  const open: PersistedOpenEntry[] = [...params.live]
  for (const entry of params.restorable) {
    if (seen.has(entry.claudeSessionId)) continue
    seen.add(entry.claudeSessionId)
    open.push({ repoId: entry.repoId, claudeSessionId: entry.claudeSessionId, title: entry.title, startedAt: entry.startedAt, cwd: entry.cwd, ...(entry.flow !== undefined ? { flow: entry.flow } : {}) })
  }
  return { limit: params.limit, open }
}
