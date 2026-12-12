// `telemetry-snapshot.json`'s only writer: the last send time that holds `usage_snapshot` to one per 24 h across relaunches. Every failure falls toward not sending.
import { z } from 'zod'
import { createJsonStore } from '@/main/platform/json-store'
import { pathOps } from '@/main/platform/paths'
import type { AppContext } from '@/main/app/context'
import type { BoardSnapshot } from '@/types/board'
import { isReadyEntry } from '@/main/repos'
import { repositorySnapshotProps, snapshotDue, snapshotProps, snapshotWindowStart } from '@/utils/telemetry/snapshot'

const CURRENT_VERSION = 1

const markerSchema = z.strictObject({ version: z.literal(CURRENT_VERSION), lastSentAt: z.iso.datetime().nullable() })

type SnapshotContext = Pick<AppContext, 'fs' | 'paths' | 'clock' | 'telemetry' | 'repos'> & {
  readonly stores: Pick<AppContext['stores'], 'pipelineState' | 'sessionIndex' | 'usageLedger' | 'telemetryConsent'>
}

export function createUsageSnapshot(ctx: SnapshotContext, params: { readonly loaded: Promise<unknown> }) {
  const store = createJsonStore({
    file: pathOps.join(ctx.paths.userData, 'telemetry-snapshot.json'),
    version: CURRENT_VERSION,
    schema: markerSchema,
    initial: { version: CURRENT_VERSION, lastSentAt: null },
    unreadable: 'reset',
    fs: ctx.fs,
  })
  let markerLoaded = false
  let inFlight: Promise<void> | null = null

  async function run(board: BoardSnapshot): Promise<void> {
    await Promise.all([ctx.stores.telemetryConsent.ready, ctx.stores.pipelineState.ready, params.loaded])
    if (!ctx.stores.telemetryConsent.effective().enabled) return
    if (!markerLoaded) {
      await store.load()
      const status = store.status()
      if (status.kind === 'unreadable' && status.reason === 'io') return
      markerLoaded = true
    }
    const now = ctx.clock.now()
    if (!snapshotDue(store.value().lastSentAt, now)) return
    const props = snapshotProps({
      repositories: board.state.repositories.length,
      tickets: ctx.stores.pipelineState.allTickets(),
      sessionStarts: ctx.stores.sessionIndex.list().map((entry) => entry.startedAt),
      usage: ctx.stores.usageLedger.recent(snapshotWindowStart(now)),
      now,
    })
    const written = await store.write({ version: CURRENT_VERSION, lastSentAt: now.toISOString() })
    if (!written.ok) return
    ctx.telemetry.track('usage_snapshot', props)
    const list = await ctx.repos.list()
    if (!list.ok) return
    for (const entry of list.repositories) {
      if (isReadyEntry(entry)) ctx.telemetry.track('repository_snapshot', repositorySnapshotProps(entry))
    }
  }

  function consider(board: BoardSnapshot): void {
    if (!ctx.telemetry.enabled || inFlight !== null) return
    inFlight = run(board)
      .catch((error: unknown) => console.error(`[telemetry] usage snapshot failed: ${error instanceof Error ? error.message : String(error)}`))
      .finally(() => {
        inFlight = null
      })
  }

  return { consider }
}
