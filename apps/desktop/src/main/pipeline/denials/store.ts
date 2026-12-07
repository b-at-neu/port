// denial-ledger.json's only writer. A file this build cannot read for an I/O reason is never overwritten; a malformed or newer-version one is recounted from the runs and replaced.
import { createJsonStore } from '@/main/platform/json-store'
import { emptyLedger, ledgerView, recordHit, seedLedger } from '@/main/pipeline/denials/model'
import { pathOps } from '@/main/platform/paths'
import type { Platform } from '@/main/platform'
import type { DenialLedgerStore } from '@/types/denial-ledger'
import type { PipelineStateStore } from '@/types/pipeline-state'
import { DENIAL_LEDGER_VERSION, denialLedgerFileSchema } from '@/utils/pipeline/denial-ledger'
import type { DenialLedgerFile } from '@/utils/pipeline/denial-ledger'

export const DENIAL_LEDGER_FILE = 'denial-ledger.json'

export function createDenialLedger(ctx: Pick<Platform, 'fs' | 'paths' | 'clock'>, pipelineState: PipelineStateStore): DenialLedgerStore {
  const path = pathOps.join(ctx.paths.userData, DENIAL_LEDGER_FILE)
  const store = createJsonStore({
    file: path,
    version: DENIAL_LEDGER_VERSION,
    schema: denialLedgerFileSchema,
    initial: emptyLedger(),
    unreadable: 'reset',
    fs: { readJson: ctx.fs.readJson, writeJsonAtomic: ctx.fs.writeJsonAtomic },
  })
  let file: DenialLedgerFile = emptyLedger()
  let writable = true
  let unreadable: string | null = null

  async function persist(next: DenialLedgerFile): Promise<void> {
    file = next
    if (!writable) return
    const result = await store.write(next)
    if (!result.ok) console.error(`[denial-ledger] could not write ${path}: ${result.message}`)
  }

  async function load(): Promise<void> {
    await store.load()
    const status = store.status()
    if (status.kind === 'unreadable') {
      if (status.reason === 'io') {
        writable = false
        unreadable = status.message
        console.error(`[denial-ledger] could not read ${path}: ${status.message} — leaving it untouched this launch`)
      } else {
        unreadable = 'reset'
        console.error(`[denial-ledger] ${path} is malformed or was written by a newer version of Port — starting over from the runs`)
      }
    }
    file = store.value()
    await pipelineState.ready
    if (file.seededAt === null) await persist(seedLedger(pipelineState.allTickets(), ctx.clock.now().toISOString()))
  }

  const ready = load()

  return {
    ready,
    record: async (repoId, { rule, ...hit }) => {
      await ready
      await persist({ ...file, repositories: { ...file.repositories, [repoId]: recordHit(file.repositories[repoId], rule, hit) } })
    },
    read: () => ({ unreadable, repositories: ledgerView(file) }),
  }
}
