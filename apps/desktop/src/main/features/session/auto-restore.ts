import type { AppContext } from '@/main/app/context'
import { listRestorable, restoreSession } from '@/main/features/session/resolve'

interface AutoRestore {
  /** Restores every available flow entry once, in sequence. Never rejects. */
  run(): Promise<void>
  /** Resolves when `run` has finished, or at once when it has not started. */
  settled(): Promise<void>
}

/** Launch step: a flow session open at quit comes back in the sidebar without a click. Plain sessions and unavailable entries stay in the restore list. */
export function createAutoRestore(ctx: AppContext): AutoRestore {
  let running: Promise<void> = Promise.resolve()

  async function restoreAll(): Promise<void> {
    const [entries, { entries: listed }] = await Promise.all([ctx.live.hostedStore.restorable(), listRestorable(ctx)])
    for (const entry of entries) {
      if (entry.flow === undefined) continue
      const available = listed.find((candidate) => candidate.restoreId === entry.restoreId)?.availability.ok === true
      if (!available) continue
      const result = await restoreSession(ctx, { restoreId: entry.restoreId })
      if (result.ok) continue
      if (result.kind === 'at-capacity') return
      console.error(`[hosting] could not restore flow session '${entry.restoreId}': ${result.kind}`)
    }
  }

  return {
    run() {
      running = restoreAll().catch((error: unknown) => {
        console.error(`[hosting] automatic restore failed: ${error instanceof Error ? error.message : String(error)}`)
      })
      return running
    },
    settled: () => running,
  }
}
