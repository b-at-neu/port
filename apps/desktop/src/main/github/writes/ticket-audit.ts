// One audit line per ticket write attempt, shared by the GitHub writes and the router.
import { appendAudit } from '@/main/github/writes/audit'
import { readOwnership } from '@/main/repos/ownership'
import type { Platform } from '@/main/platform'
import type { TicketAuditEntry, TicketWriteAction, TicketWriteResult, VendorTicketWrite } from '@/types/ticket-writes'
import type { RepoId } from '@/utils/repos'
import { ticketKey } from '@/utils/tickets/key'

export interface TicketAuditBase {
  readonly repo: string
  readonly repoId: RepoId
  readonly action: TicketWriteAction
  /** `null` for a create, whose number is read back from the result. */
  readonly number: number | null
  readonly related: number | null
  readonly bodyBytes: number | null
  readonly titleChanged: boolean
}

export interface TicketAuditPlace {
  readonly repoRoot: string
  readonly auditDir: string
  readonly prefix: string
}

/** Refusals are not failures: nothing was sent. `may-exist` is its own state so a create is never retried blind. */
export function ticketOutcome(result: TicketWriteResult): Pick<TicketAuditEntry, 'result' | 'failure' | 'refusal'> {
  if (result.ok) return { result: 'applied', failure: null, refusal: null }
  switch (result.kind) {
    case 'taken-up':
      return { result: 'refused', failure: null, refusal: result.reason }
    case 'invalid':
      return { result: 'refused', failure: result.message, refusal: null }
    case 'not-found':
      return { result: 'refused', failure: `No issue ${String(result.number)}`, refusal: null }
    case 'ownership-unreadable':
      return { result: 'refused', failure: `Couldn't read ${result.path}: ${result.message}`, refusal: null }
    case 'owned-by-terminal':
      return { result: 'refused', failure: `The terminal cockpit owns this repository (${result.path})`, refusal: null }
    case 'may-exist':
      return { result: 'uncertain', failure: result.message, refusal: null }
    case 'failed':
      return { result: 'failed', failure: `${result.classification}: ${result.message.split('\n')[0] ?? ''}`.trimEnd(), refusal: null }
  }
}

/** Reads ownership before `run` makes its one call, then appends one audit line whatever came back. */
export async function auditedTicketWrite(ctx: Pick<Platform, 'git' | 'fs' | 'clock'>, place: TicketAuditPlace, base: TicketAuditBase, run: () => Promise<VendorTicketWrite>): Promise<TicketWriteResult> {
  const ownership = await readOwnership(ctx, { repoRoot: place.repoRoot, repo: base.repo })
  const done: VendorTicketWrite =
    ownership.kind === 'unreadable'
      ? { result: { ok: false, kind: 'ownership-unreadable', path: ownership.path, message: ownership.message }, call: null }
      : ownership.kind === 'terminal'
        ? { result: { ok: false, kind: 'owned-by-terminal', path: ownership.path, since: ownership.since }, call: null }
        : await run()
  const number = base.number ?? (done.result.ok ? done.result.number : null)
  const entry: TicketAuditEntry = {
    at: ctx.clock.now().toISOString(),
    ...base,
    number,
    key: number === null ? null : ticketKey(place.prefix, number),
    relatedKey: base.related === null ? null : ticketKey(place.prefix, base.related),
    ownership: ownership.kind,
    call: done.call,
    ...ticketOutcome(done.result),
  }
  await appendAudit(place.auditDir, entry)
  return done.result
}
