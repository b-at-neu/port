// The mirror writes that follow no transition: the terminal state of a merged pull request, and the per-poll retry of a failed mirror.
import { retargetPullRequest } from '@/main/github/writes/retarget'
import type { StateWriteContext } from '@/main/pipeline/context'
import { isOpen } from '@/main/pipeline/runs'
import type { StageLauncherHandle } from '@/types/stage'
import { closeOrder, retargetsAfterClose } from '@/main/pipeline/state/retarget'
import { mirrorItem } from '@/main/pipeline/state/writer'
import { readOwnership } from '@/main/repos/ownership'
import type { ReadyEntry } from '@/types/actions'
import type { ClosedPull } from '@/types/github'
import type { TicketRef } from '@/types/pipeline-state'
import type { ItemRef } from '@/types/tracker'
import type { WriteOutcome } from '@/types/writes'
import type { Ticket } from '@/utils/pipeline/ticket'

type FinishContext = StateWriteContext & { readonly live: { readonly stageLauncher: Pick<StageLauncherHandle, 'supersede'> } }

const RETRY_LIMIT = 10
const RETRY_BACKOFF_MS = 5 * 60 * 1000

interface FinishedItems {
  readonly closed: readonly ItemRef[]
  readonly merged: readonly number[]
  readonly closedPulls: readonly ClosedPull[]
}

/** The half that names a ticket in an audit entry: its pull request when it has one. */
function refOf(ticket: Ticket): TicketRef {
  return ticket.pr === null ? { kind: 'issue', number: ticket.ticket } : { kind: 'pull-request', number: ticket.pr.number }
}

const retryKey = (entry: ReadyEntry, ticket: Ticket): string => `${entry.id}:${String(ticket.ticket)}`

const mirror = (ctx: StateWriteContext, entry: ReadyEntry, ref: TicketRef, action: string, auditDir: string): Promise<WriteOutcome> => mirrorItem(ctx, { entry, ref, action, auditDir })

/** The tickets stacked on a merged one: each moves down to whatever the merged ticket was itself stacked on. */
export function restacksAfter(tickets: readonly Ticket[], merged: Pick<Ticket, 'ticket' | 'stackedOn'>): readonly Ticket[] {
  return tickets.filter((ticket) => ticket.stackedOn === merged.ticket && ticket.ticket !== merged.ticket)
}

/** Moves each ticket stacked on a pull request that closed unmerged onto its base, in the app's own repositories only. Returns the closed numbers that must outlive this poll's prune, because a base write failed and the next poll retries it. */
async function retargetAfterClose(ctx: StateWriteContext, entry: ReadyEntry, finished: FinishedItems, auditDir: string): Promise<ReadonlySet<number>> {
  const keep = new Set<number>()
  const store = ctx.stores.pipelineState
  const closedPrs = new Set(finished.closed.filter((ref) => ref.kind === 'pull-request').map((ref) => ref.number))
  const closed = [...closedPrs].filter((number) => !finished.merged.includes(number)).flatMap((number) => store.ticket(entry.id, { kind: 'pull-request', number }) ?? [])
  if (closed.length === 0) return keep
  const ownership = await readOwnership(ctx, { repoRoot: entry.path, repo: entry.config.repo })
  if (ownership.kind !== 'app') return keep

  for (const lower of closeOrder(store.tickets(entry.id) ?? [], closed)) {
    if (lower.pr === null) continue
    const pull = finished.closedPulls.find((candidate) => candidate.number === lower.pr?.number)
    for (const move of retargetsAfterClose(store.tickets(entry.id) ?? [], lower, pull, entry.config.branches.integration, closedPrs)) {
      if (move.base !== null && move.upper.pr !== null) {
        const wrote = await retargetPullRequest(ctx, { repo: entry.config.repo, repoId: entry.id, auditDir }, { number: move.upper.pr.number, base: move.base, closed: lower.pr.number })
        if (wrote.kind === 'write-failed') {
          keep.add(lower.pr.number)
          continue
        }
      }
      const upperRef = refOf(move.upper)
      const restacked = await store.apply(entry.id, upperRef, { kind: 'restacked', stackedOn: move.stackedOn, dropOid: move.dropOid }, null)
      if (restacked.ok) await mirror(ctx, entry, upperRef, 'mirror-restacked', auditDir)
      else keep.add(lower.pr.number)
    }
  }
  return keep
}

/** Marks each merged pull request the store holds done and shows it on both halves, stops the runs still open on it, restacks what sat on it, moves what sat on a pull request closed unmerged onto its base, then prunes `closed` except what that move still has to retry. */
export async function finishPipelineState(ctx: FinishContext, entry: ReadyEntry, finished: FinishedItems, auditDir: string): Promise<void> {
  const store = ctx.stores.pipelineState
  for (const number of finished.merged) {
    const ref: TicketRef = { kind: 'pull-request', number }
    const before = store.ticket(entry.id, ref)
    if (before === null) continue
    const open = before.runs.filter(isOpen)
    const merged = await store.apply(entry.id, ref, { kind: 'merged' }, null)
    if (merged.ok) {
      for (const run of open) await ctx.live.stageLauncher.supersede(entry.id, run.id)
      await mirror(ctx, entry, ref, 'mirror-merged', auditDir)
    }
    for (const upper of restacksAfter(store.tickets(entry.id) ?? [], before)) {
      const upperRef = refOf(upper)
      const restacked = await store.apply(entry.id, upperRef, { kind: 'restacked', stackedOn: before.stackedOn }, null)
      if (restacked.ok) await mirror(ctx, entry, upperRef, 'mirror-restacked', auditDir)
    }
  }
  const keep = await retargetAfterClose(ctx, entry, finished, auditDir)
  await store.prune(entry.id, finished.closed.filter((ref) => !(ref.kind === 'pull-request' && keep.has(ref.number))))
}

/** Retries each failed ticket at most once per backoff window, so a failure that persists neither floods the audit log nor re-reads the item on every poll. */
export async function retryMirrors(ctx: StateWriteContext, entry: ReadyEntry, auditDir: string, retried: Map<string, number>): Promise<void> {
  const failed = (ctx.stores.pipelineState.tickets(entry.id) ?? []).filter((ticket) => ticket.mirror.failure !== null)
  const failedKeys = new Set(failed.map((ticket) => retryKey(entry, ticket)))
  for (const key of retried.keys()) if (key.startsWith(`${entry.id}:`) && !failedKeys.has(key)) retried.delete(key)
  const now = ctx.clock.now().getTime()
  const due = failed.filter((ticket) => {
    const last = retried.get(retryKey(entry, ticket))
    return last === undefined || now - last >= RETRY_BACKOFF_MS
  })
  for (const ticket of due.slice(0, RETRY_LIMIT)) {
    retried.set(retryKey(entry, ticket), now)
    await mirror(ctx, entry, refOf(ticket), 'mirror-retry', auditDir)
  }
}
