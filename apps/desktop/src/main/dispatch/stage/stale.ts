// Pure decisions for the interrupted-entry sweeper: which entries moved on, and which usage-limit ones may resume.
// Every rule fails toward keeping an entry — a wrongly kept row costs a glance, a wrongly cleared one hides work.
import { RUN_TARGET } from '@/types/dispatch'
import type { DispatchRecord, RepoDispatchStatus } from '@/types/dispatch'
import type { ItemsByNumberFetch } from '@/types/github'
import type { RepositoryState } from '@/types/state'
import type { InterruptedStage } from '@/types/stage'
import type { ItemRef } from '@/types/tracker'
import { refKey, sameRef } from '@/utils/pipeline/item-ref'
import { NETWORK_BACKOFF_MS } from '@/utils/pipeline/ticket'

/** Past `resetsAt`, a usage-limit entry waits this long more before it resumes on its own. */
export const AUTO_RESUME_GRACE_MS = 60_000

/** Covers the gap between a session's exit and its hand-back write. */
export const ORPHAN_GRACE_MS = 60_000

export interface StaleVerdict {
  /** Registry ids that have moved on. */
  readonly clear: readonly string[]
  /** Refs the open-only sweep no longer returns — the caller resolves them with one `ctx.tracker.readItemsByNumber`. */
  readonly recheck: readonly ItemRef[]
}

interface StaleInput {
  /** One repository's own interrupted entries. */
  readonly entries: readonly InterruptedStage[]
  readonly repo: RepositoryState
  readonly recent: readonly DispatchRecord[]
}

function instantOf(value: string): number {
  return Date.parse(value)
}

function sameTicket(a: Pick<InterruptedStage, 'kind' | 'number'>, b: Pick<InterruptedStage, 'kind' | 'number'>): boolean {
  return a.kind === b.kind && a.number === b.number
}

/** A dispatch record newer than the interruption means the ticket was launched again; a `failed` record never created a session. */
function hasNewerSession(entry: InterruptedStage, recent: readonly DispatchRecord[]): boolean {
  const since = instantOf(entry.interruptedAt)
  return recent.some((r) => r.state !== 'failed' && sameTicket(r, entry) && instantOf(r.at) > since)
}

/** Only the newest entry of a ticket survives; a tie keeps the later one in list order. */
function isSupersededByEntry(entry: InterruptedStage, index: number, entries: readonly InterruptedStage[]): boolean {
  const at = instantOf(entry.interruptedAt)
  return entries.some((other, otherIndex) => {
    if (otherIndex === index || !sameTicket(other, entry)) return false
    const otherAt = instantOf(other.interruptedAt)
    return otherAt > at || (otherAt === at && otherIndex > index)
  })
}

/** The repository's GitHub read is trustworthy for this entry only when it is complete and was taken after the interruption. */
function cleanReadAfter(repo: RepositoryState, interruptedAt: string): repo is Extract<RepositoryState, { readonly ok: true }> {
  if (!repo.ok || repo.unavailable.length > 0 || repo.truncated.length > 0) return false
  const github = repo.freshness.github
  return 'at' in github && instantOf(github.at) >= instantOf(interruptedAt)
}

/** `staleInterrupted({ entries, repo, recent })` — a blind, partial or too-old read clears nothing and rechecks nothing. */
export function staleInterrupted(input: StaleInput): StaleVerdict {
  const clear: string[] = []
  const recheck = new Map<string, ItemRef>()

  input.entries.forEach((entry, index) => {
    if (hasNewerSession(entry, input.recent) || isSupersededByEntry(entry, index, input.entries)) {
      clear.push(entry.id)
      return
    }
    const repo = input.repo
    if (!cleanReadAfter(repo, entry.interruptedAt)) return
    const item = repo.items.find((candidate) => candidate.kind === entry.kind && candidate.number === entry.number)
    if (item === undefined) {
      recheck.set(refKey(entry), { kind: entry.kind, number: entry.number })
    } else {
      const { ticket } = item
      if (ticket === null || ticket.stage !== entry.stage) {
        clear.push(entry.id)
      } else if (entry.agent === 'plan' && ticket.status.kind === 'waiting-on-you' && ticket.status.gate === 'plan-approval') {
        // Plan session interrupted while the ticket awaits plan approval — keep it for Restart.
      } else if (ticket.status.kind === 'queued') {
        // Re-queued at the same stage means about to run again, not moved on — keep it.
      } else if (ticket.status.kind !== 'running') {
        clear.push(entry.id)
      }
    }
  })

  return { clear, recheck: [...recheck.values()] }
}

/** `clearedByRecheck(entries, fetch)` — a number the live read resolves is merged, closed, or open outside the label sweep (so not in flight); all three clear. A failed read or an unresolvable ref keeps the entry. The number match on `resolved` is deliberate: on GitHub a ref's kind is advisory. */
export function clearedByRecheck(entries: readonly InterruptedStage[], fetch: ItemsByNumberFetch): readonly string[] {
  if (!fetch.ok) return []
  const resolved = new Set(fetch.resolved.map((item) => item.number))
  return entries.filter((entry) => resolved.has(entry.number) && !fetch.unavailable.some((missing) => sameRef(missing, entry))).map((entry) => entry.id)
}

function mayAutoLaunch(status: readonly RepoDispatchStatus[], repoId: InterruptedStage['repoId']): boolean {
  const repo = status.find((s) => s.repoId === repoId)
  return repo !== undefined && repo.owner === 'app' && repo.runState === RUN_TARGET.run
}

/** Retries after which a network entry is restarted instead of resumed. */
export const NETWORK_RETRY_LIMIT = NETWORK_BACKOFF_MS.length

/** `autoResumable(entries, now, status)` — usage-limit entries past their reset plus network entries past their backoff, whose repository this app owns and is running, oldest interruption first. A paused, draining, unowned or unreadable repository never launches. */
export function autoResumable(entries: readonly InterruptedStage[], now: Date, status: readonly RepoDispatchStatus[]): readonly string[] {
  return entries
    .filter((entry) => {
      if ((entry.reason !== 'usage-limit' && entry.reason !== 'network') || entry.resetsAt === null || entry.claudeSessionId === null) return false
      if (entry.reason === 'network' && entry.networkRetries >= NETWORK_RETRY_LIMIT) return false
      const grace = entry.reason === 'usage-limit' ? AUTO_RESUME_GRACE_MS : 0
      return instantOf(entry.resetsAt) + grace <= now.getTime() && mayAutoLaunch(status, entry.repoId)
    })
    .sort((a, b) => instantOf(a.interruptedAt) - instantOf(b.interruptedAt))
    .map((entry) => entry.id)
}

/** Network entries with nothing left to resume: retries used up, or no session id to resume. Only on an owned, running repository. */
export function networkGivenUp(entries: readonly InterruptedStage[], status: readonly RepoDispatchStatus[]): readonly string[] {
  return entries.filter((entry) => entry.reason === 'network' && (entry.networkRetries >= NETWORK_RETRY_LIMIT || entry.claudeSessionId === null) && mayAutoLaunch(status, entry.repoId)).map((entry) => entry.id)
}

export interface OrphanVerdict {
  /** Every open run whose worktree no live session holds. */
  readonly orphaned: readonly string[]
  /** The orphans seen for at least `ORPHAN_GRACE_MS`. */
  readonly due: readonly string[]
}

/** Running entries whose worktree no live session holds. One is marked as died-without-a-hand-back only after it has stayed orphaned for the grace window. */
export function orphanedRunning(running: readonly InterruptedStage[], liveWorktreePaths: readonly string[], samePath: (a: string, b: string) => boolean, firstSeen: ReadonlyMap<string, number>, now: number): OrphanVerdict {
  const orphaned = running.filter((entry) => !liveWorktreePaths.some((path) => samePath(path, entry.worktree.path))).map((entry) => entry.id)
  const due = orphaned.filter((id) => {
    const seen = firstSeen.get(id)
    return seen !== undefined && now - seen >= ORPHAN_GRACE_MS
  })
  return { orphaned, due }
}
