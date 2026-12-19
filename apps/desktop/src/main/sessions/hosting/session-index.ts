// session-index.json's only writer: durable history of every app-hosted session, for the Board pane. Never a restore set.
import { z } from 'zod'
import type { FileResult } from '@/types/platform'
import type { HostedSessionSnapshot } from '@/types/hosting'
import type { SessionIndex, SessionIndexEntry } from '@/types/session-index'
import { createJsonStore } from '@/main/platform/json-store'
import { isFlowTag } from '@/main/sessions/hosting/persist'

const CURRENT_VERSION = 1
export const SESSION_INDEX_CAP = 500
const LAST_ACTIVE_RESOLUTION_MS = 30_000

const indexFileSchema = z.object({ version: z.literal(CURRENT_VERSION), entries: z.array(z.unknown()) })

interface CreateSessionIndexParams {
  readonly path: string
  readonly readJson: <T>(path: string) => Promise<FileResult<T>>
  readonly writeJsonAtomic: (path: string, value: unknown) => Promise<FileResult<void>>
  readonly now: () => Date
}

function isNullableString(value: unknown): boolean {
  return value === null || typeof value === 'string'
}

function isStageTag(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false
  const tag = value as Record<string, unknown>
  return typeof tag.agent === 'string' && typeof tag.number === 'number' && typeof tag.kind === 'string'
}

function isEntry(value: unknown): value is SessionIndexEntry {
  if (typeof value !== 'object' || value === null) return false
  const e = value as Record<string, unknown>
  return (
    typeof e.claudeSessionId === 'string' &&
    e.claudeSessionId !== '' &&
    typeof e.startedAt === 'string' &&
    e.startedAt !== '' &&
    isNullableString(e.repoId) &&
    typeof e.cwd === 'string' &&
    isNullableString(e.branch) &&
    isNullableString(e.title) &&
    (e.stage === null || isStageTag(e.stage)) &&
    (e.flow === undefined || e.flow === null || isFlowTag(e.flow)) &&
    isNullableString(e.endedAt) &&
    (e.lastActiveAt === undefined || isNullableString(e.lastActiveAt)) &&
    (e.costUsd === null || typeof e.costUsd === 'number') &&
    isNullableString(e.operatorJoinedAt)
  )
}

function isWorking(phase: HostedSessionSnapshot['phase']): boolean {
  return phase === 'streaming' || phase === 'interrupting'
}

function capped(entries: readonly SessionIndexEntry[]): SessionIndexEntry[] {
  if (entries.length <= SESSION_INDEX_CAP) return [...entries]
  return [...entries].sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, SESSION_INDEX_CAP)
}

/** A missing or malformed file loads empty (`reset`) and a write failure keeps the in-memory state, both failing toward fewer past links. */
export function createSessionIndex(params: CreateSessionIndexParams): SessionIndex {
  const store = createJsonStore({
    file: params.path,
    version: CURRENT_VERSION,
    schema: indexFileSchema,
    initial: { version: CURRENT_VERSION, entries: [] },
    unreadable: 'reset',
    fs: { readJson: params.readJson, writeJsonAtomic: params.writeJsonAtomic },
  })
  let entries = new Map<string, SessionIndexEntry>()
  const costBases = new Map<string, number>()
  const lastPhase = new Map<string, HostedSessionSnapshot['phase']>()
  let writing = false
  let loading = false
  let deferred = false
  let pending: string | null = null
  let lastWritten: string | null = null

  function flush(): void {
    if (loading) {
      deferred = true
      return
    }
    const document: z.infer<typeof indexFileSchema> = { version: CURRENT_VERSION, entries: capped([...entries.values()]) }
    const json = JSON.stringify(document)
    if (json === lastWritten) return
    if (writing) {
      pending = json
      return
    }
    writing = true
    void store.write(document).then((result) => {
      if (result.ok) lastWritten = json
      else console.error(`[hosting] could not write ${params.path}: ${result.message}`)
      writing = false
      if (pending !== null) {
        const next = pending
        pending = null
        if (next !== lastWritten) flush()
      }
    })
  }

  let loadPromise: Promise<void> | null = null

  function load(): Promise<void> {
    loadPromise ??= loadFile()
    return loadPromise
  }

  async function loadFile(): Promise<void> {
    loading = true
    try {
      await readFile()
    } finally {
      loading = false
      if (deferred) {
        deferred = false
        flush()
      }
    }
  }

  async function readFile(): Promise<void> {
    await store.load()
    const status = store.status()
    if (status.kind === 'unreadable') {
      console.error(`[hosting] could not read ${params.path}: ${status.message} — starting empty`)
      return
    }
    const loaded = new Map<string, SessionIndexEntry>()
    for (const entry of store.value().entries.filter(isEntry)) {
      loaded.set(entry.claudeSessionId, { ...entry, lastActiveAt: entry.lastActiveAt ?? null, flow: entry.flow ?? null })
    }
    // Anything observed before the load settled is newer than the file.
    for (const [id, entry] of entries) loaded.set(id, entry)
    entries = loaded
  }

  function observe(snapshot: HostedSessionSnapshot): void {
    const id = snapshot.claudeSessionId
    if (id === null) return
    const existing = entries.get(id)
    if (!costBases.has(snapshot.sessionKey)) costBases.set(snapshot.sessionKey, existing?.costUsd ?? 0)
    const reading = snapshot.usage?.costUsd ?? null
    const costUsd = reading === null ? (existing?.costUsd ?? null) : (costBases.get(snapshot.sessionKey) ?? 0) + reading
    const ended = snapshot.phase === 'ended'
    const working = isWorking(snapshot.phase)
    const priorPhase = lastPhase.get(snapshot.sessionKey)
    const wasWorking = priorPhase !== undefined && isWorking(priorPhase)
    if (ended) lastPhase.delete(snapshot.sessionKey)
    else lastPhase.set(snapshot.sessionKey, snapshot.phase)
    const now = params.now()
    const previous = existing?.lastActiveAt ?? null
    const recent = previous !== null && now.getTime() - Date.parse(previous) < LAST_ACTIVE_RESOLUTION_MS
    const stamp = working || wasWorking
    const lastActiveAt = stamp && !(working && wasWorking && recent) ? now.toISOString() : previous
    const next: SessionIndexEntry = {
      claudeSessionId: id,
      repoId: snapshot.repoId,
      cwd: snapshot.workspace.folder,
      branch: snapshot.workspace.worktree?.branch ?? null,
      title: snapshot.title ?? existing?.title ?? null,
      stage: snapshot.stage ?? existing?.stage ?? null,
      flow: snapshot.flow ?? existing?.flow ?? null,
      startedAt: existing !== undefined && existing.startedAt < snapshot.startedAt ? existing.startedAt : snapshot.startedAt,
      endedAt: ended ? (existing?.endedAt ?? now.toISOString()) : null,
      lastActiveAt,
      costUsd,
      operatorJoinedAt: existing?.operatorJoinedAt ?? snapshot.operatorJoinedAt,
    }
    if (existing !== undefined && JSON.stringify(existing) === JSON.stringify(next)) return
    entries.set(id, next)
    flush()
  }

  async function find(claudeSessionId: string): Promise<SessionIndexEntry | null> {
    await load()
    return entries.get(claudeSessionId) ?? null
  }

  return { load, observe, list: () => capped([...entries.values()]), find }
}
