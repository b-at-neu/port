// `scope-snapshots.json`'s only writer: the gate state of each scope session by Claude session id, so a resumed session keeps its approvals and the tickets it already wrote. Every failure reads as "no snapshot", which gives a fresh gate.
import { z } from 'zod'
import { createJsonStore } from '@/main/platform/json-store'
import { pathOps } from '@/main/platform/paths'
import type { ScopeGateSnapshot } from '@/main/features/flow/scope/gate'
import type { Platform } from '@/main/platform'

const CURRENT_VERSION = 1
const MAX_ENTRIES = 50

const fileSchema = z.object({ version: z.literal(CURRENT_VERSION), sessions: z.record(z.string(), z.unknown()) })
const entrySchema = z.object({ runKey: z.string().min(1), savedAt: z.string(), gate: z.unknown() })

type File = z.infer<typeof fileSchema>

export interface StoredScope {
  readonly runKey: string
  /** Validated by `createScopeGate`, not here. */
  readonly gate: unknown
}

export interface ScopeSnapshotStore {
  find(sessionId: string): Promise<StoredScope | null>
  save(sessionId: string, snapshot: { readonly runKey: string; readonly gate: ScopeGateSnapshot }): void
  drop(sessionId: string): void
}

export function createScopeSnapshots(ctx: Pick<Platform, 'fs' | 'clock' | 'paths'>): ScopeSnapshotStore {
  const store = createJsonStore<File>({ file: pathOps.join(ctx.paths.userData, 'scope-snapshots.json'), version: CURRENT_VERSION, schema: fileSchema, initial: { version: CURRENT_VERSION, sessions: {} }, unreadable: 'reset', fs: ctx.fs })
  let loading: Promise<void> | null = null
  const loaded = (): Promise<void> => {
    loading ??= store.load().then(() => {
      const status = store.status()
      if (status.kind === 'unreadable') console.error(`[scope] ${status.message}; starting with no saved scope state`)
    })
    return loading
  }

  let pending: Promise<void> = Promise.resolve()
  const write = (change: (sessions: File['sessions']) => File['sessions']): void => {
    pending = pending
      .then(loaded)
      .then(() => store.update((current) => ({ version: CURRENT_VERSION, sessions: change(current.sessions) })))
      .then((result) => {
        if (!result.ok) console.error(`[scope] could not save the scope state: ${result.message}`)
      })
  }

  return {
    async find(sessionId) {
      await loaded()
      await pending
      const parsed = entrySchema.safeParse(store.value().sessions[sessionId])
      return parsed.success ? { runKey: parsed.data.runKey, gate: parsed.data.gate } : null
    },

    save(sessionId, snapshot) {
      const savedAt = ctx.clock.now().toISOString()
      write((sessions) => {
        const newest = Object.entries({ ...sessions, [sessionId]: { runKey: snapshot.runKey, savedAt, gate: snapshot.gate } })
          .sort(([, a], [, b]) => savedAtOf(b).localeCompare(savedAtOf(a)))
          .slice(0, MAX_ENTRIES)
        return Object.fromEntries(newest)
      })
    },

    drop(sessionId) {
      write((sessions) => Object.fromEntries(Object.entries(sessions).filter(([id]) => id !== sessionId)))
    },
  }
}

/** An entry without a readable stamp sorts oldest, so it is the first one evicted. */
function savedAtOf(entry: unknown): string {
  const parsed = entrySchema.safeParse(entry)
  return parsed.success ? parsed.data.savedAt : ''
}
