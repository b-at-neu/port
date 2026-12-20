// The Worktrees view's rows: every repository's worktrees joined to its ticket and its sessions. Pure, no DOM.
import type { BoardSnapshot } from '@/types/board'
import type { HostedSessionSnapshot } from '@/types/hosting'
import type { ForcedFlags, InspectedWorktree, ReclaimerFailure, WorktreesReport } from '@/types/reclaimer'
import type { PillStatus } from '@/types/components'
import { forcedReclaimFor, orphanName } from '@/renderer/pages/settings/worktrees/model'
import { isRunningSession } from '@/utils/stage/live'
import type { RepoId } from '@/utils/repos'

export type TicketStatus = 'open' | 'merged' | 'closed' | 'unknown' | 'none'

export type NoRemovalReason = 'live-session' | 'active' | 'unresolved' | 'outside'

export type Removal =
  | { readonly kind: 'reclaim'; readonly issue: number }
  | { readonly kind: 'forced'; readonly flags: ForcedFlags }
  | { readonly kind: 'purge' }
  | { readonly kind: 'discard-leftover' }
  | { readonly kind: 'none'; readonly reason: NoRemovalReason }

export interface LastSession {
  readonly title: string | null
  readonly startedAt: string
  readonly live: boolean
}

export interface WorktreeRowView {
  readonly key: string
  readonly repoId: RepoId
  readonly repoName: string
  readonly path: string
  readonly name: string
  readonly branch: string | null
  readonly number: number | null
  readonly title: string | null
  readonly status: TicketStatus
  readonly live: boolean
  readonly lastSession: LastSession | null
  readonly leftover: boolean
  /** A stage cannot start while this worktree exists. */
  readonly blocking: boolean
  readonly removal: Removal
  /** `null` for an untracked directory. */
  readonly worktree: InspectedWorktree | null
}

export interface RepoReport {
  readonly repoId: RepoId
  readonly repoName: string
  readonly report: WorktreesReport | undefined
}

export const STATUS_PILL: Readonly<Record<TicketStatus, PillStatus>> = {
  open: 'working',
  merged: 'success',
  closed: 'idle',
  unknown: 'attention',
  none: 'idle',
}

function ticketStatus(worktree: InspectedWorktree): TicketStatus {
  if (worktree.issue === null) return 'none'
  switch (worktree.itemState) {
    case 'OPEN':
      return 'open'
    case 'MERGED':
      return 'merged'
    case 'CLOSED':
      return 'closed'
    case null:
      return 'unknown'
  }
}

/** Ticket titles keyed by repository and number. */
export function ticketTitles(snapshot: BoardSnapshot | undefined): ReadonlyMap<string, string> {
  const titles = new Map<string, string>()
  for (const repo of snapshot?.state.repositories ?? []) {
    if (!repo.ok) continue
    for (const item of repo.items) titles.set(titleKey(repo.repoId, item.number), item.title)
  }
  return titles
}

function titleKey(repoId: RepoId, number: number): string {
  return `${repoId}#${String(number)}`
}

function sessionsOf(sessions: readonly HostedSessionSnapshot[], repoId: RepoId, worktree: InspectedWorktree): readonly HostedSessionSnapshot[] {
  const inRepo = sessions.filter((session) => session.workspace.worktree !== null && session.repoId === repoId)
  const byPath = inRepo.filter((session) => session.workspace.worktree?.path === worktree.path)
  const branch = worktree.branch
  const matched = byPath.length > 0 || branch === null ? byPath : inRepo.filter((session) => session.workspace.worktree?.branch === branch)
  return matched.sort((a, b) => b.startedAt.localeCompare(a.startedAt))
}

function removalFor(worktree: InspectedWorktree, live: boolean, blocking: boolean): Removal {
  if (live) return { kind: 'none', reason: 'live-session' }
  if (blocking) return { kind: 'discard-leftover' }
  if (worktree.reclaimable && worktree.issue !== null) return { kind: 'reclaim', issue: worktree.issue }
  const flags = forcedReclaimFor(worktree)
  if (flags !== null) return { kind: 'forced', flags }
  if (worktree.state === 'active') return { kind: 'none', reason: 'active' }
  if (worktree.state === 'outside') return { kind: 'none', reason: 'outside' }
  return { kind: 'none', reason: 'unresolved' }
}

function worktreeRow(entry: RepoReport, worktree: InspectedWorktree, sessions: readonly HostedSessionSnapshot[], titles: ReadonlyMap<string, string>, blockers: ReadonlySet<string>): WorktreeRowView {
  const matched = sessionsOf(sessions, entry.repoId, worktree)
  const live = matched.some((session) => isRunningSession(session.phase))
  const blocking = blockers.has(worktree.path) && !live
  const newest = matched[0]
  const status = ticketStatus(worktree)
  return {
    key: `${entry.repoId}:${worktree.path}`,
    repoId: entry.repoId,
    repoName: entry.repoName,
    path: worktree.path,
    name: worktree.pathBasename,
    branch: worktree.branch,
    number: worktree.issue,
    title: worktree.issue === null ? null : (titles.get(titleKey(entry.repoId, worktree.issue)) ?? null),
    status,
    live,
    lastSession: newest === undefined ? null : { title: newest.title, startedAt: newest.startedAt, live: isRunningSession(newest.phase) },
    leftover: (status === 'merged' || status === 'closed') && !live,
    blocking,
    removal: removalFor(worktree, live, blocking),
    worktree,
  }
}

function orphanRow(entry: RepoReport, dir: string): WorktreeRowView {
  return {
    key: `${entry.repoId}:${dir}`,
    repoId: entry.repoId,
    repoName: entry.repoName,
    path: dir,
    name: orphanName(dir),
    branch: null,
    number: null,
    title: null,
    status: 'none',
    live: false,
    lastSession: null,
    leftover: false,
    blocking: false,
    removal: { kind: 'purge' },
    worktree: null,
  }
}

function compareRows(a: WorktreeRowView, b: WorktreeRowView): number {
  if (a.blocking !== b.blocking) return a.blocking ? -1 : 1
  if (a.leftover !== b.leftover) return a.leftover ? -1 : 1
  return a.repoName.localeCompare(b.repoName) || (a.number ?? Number.MAX_SAFE_INTEGER) - (b.number ?? Number.MAX_SAFE_INTEGER) || a.path.localeCompare(b.path)
}

/** Worktrees blocking a stage first, then leftovers, then by repository and ticket number. */
export function worktreeRows(reports: readonly RepoReport[], sessions: readonly HostedSessionSnapshot[], titles: ReadonlyMap<string, string>, blockers: ReadonlySet<string>): readonly WorktreeRowView[] {
  const rows = reports.flatMap((entry) => {
    if (entry.report?.ok !== true) return []
    const { worktrees, orphanDirs } = entry.report
    return [...worktrees.map((worktree) => worktreeRow(entry, worktree, sessions, titles, blockers)), ...orphanDirs.map((dir) => orphanRow(entry, dir))]
  })
  return rows.sort(compareRows)
}

export interface ReportFailure {
  readonly repoName: string
  readonly failure: ReclaimerFailure
}

export function reportFailures(reports: readonly RepoReport[]): readonly ReportFailure[] {
  return reports.flatMap((entry) => (entry.report !== undefined && !entry.report.ok ? [{ repoName: entry.repoName, failure: entry.report }] : []))
}

export interface ReportWarning {
  readonly repoName: string
  readonly kind: 'github' | 'porcelain'
}

export function reportWarnings(reports: readonly RepoReport[]): readonly ReportWarning[] {
  return reports.flatMap((entry) => {
    if (entry.report?.ok !== true) return []
    return [
      ...(entry.report.githubResolution === 'unavailable' ? [{ repoName: entry.repoName, kind: 'github' as const }] : []),
      ...(entry.report.porcelainJoin === 'unavailable' ? [{ repoName: entry.repoName, kind: 'porcelain' as const }] : []),
    ]
  })
}

/** Worktrees `Remove finished` would reclaim: every reclaimable row of one repository. */
export function finishedCount(rows: readonly WorktreeRowView[]): number {
  return rows.filter((row) => row.worktree?.reclaimable === true && !row.live).length
}
