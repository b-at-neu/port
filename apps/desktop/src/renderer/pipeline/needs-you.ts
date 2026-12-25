// Pure "needs you" derivation, built on `projectBoard`'s own rows so
// `actions`/`decisions` availability is reused, never re-derived.
import type { BudgetNote } from '@/types/dispatch'
import type { HostedSessionSnapshot, SessionKey } from '@/types/hosting'
import type { InterruptedStage } from '@/types/stage'
import type { RepoId } from '@/utils/repos'
import type { TickHeld } from '@/types/tick'
import { isRecord } from '@/utils/guards'
import { isRunningSession } from '@/utils/stage/live'
import { sessionTitle } from '@/utils/hosting/label'
import { folderLabel } from '@/utils/workspace/label'
import { escalationOf } from '@/utils/actions/decide'
import { failingDispatches } from '@/renderer/pipeline/dispatch-failures'
import { projectBoard } from '@/renderer/pipeline/project'
import { readyRepositories } from '@/renderer/pipeline/repos'
import { rowKey } from '@/renderer/pipeline/row-key'
import { stageRunsAgent, ticketViewOfItem } from '@/utils/pipeline/stages'
import { needsYouKindOf, waitsOnYou as stagesWaitsOnYou } from '@/utils/pipeline/stages'
import { isStuckTicket, stuckRepo } from '@/utils/pipeline/stuck'
import type { BoardItemRow, BoardSnapshot, NeedsYouItem } from '@/types/board'

function lineCount(value: unknown): number {
  return typeof value === 'string' && value.length > 0 ? value.replace(/\n$/, '').split('\n').length : 0
}

/** The `+N −N` of a paused edit, counted from its own input — `null` for a notebook edit or an input of an unexpected shape. */
export function editCountsOf(toolName: string, input: Readonly<Record<string, unknown>>): { readonly additions: number; readonly deletions: number } | null {
  if (toolName === 'Write') return { additions: lineCount(input.content), deletions: 0 }
  if (toolName === 'Edit') return { additions: lineCount(input.new_string), deletions: lineCount(input.old_string) }
  if (toolName === 'MultiEdit' && Array.isArray(input.edits)) {
    const edits = input.edits.filter(isRecord)
    return { additions: edits.reduce((sum, edit) => sum + lineCount(edit.new_string), 0), deletions: edits.reduce((sum, edit) => sum + lineCount(edit.old_string), 0) }
  }
  return null
}

/** A row is the operator's only when its stage is a gate and no auto-approval is about to clear it. */
export function waitsOnYou(row: BoardItemRow): boolean {
  return stagesWaitsOnYou(ticketViewOfItem(row.item), row.autoApproving)
}

// A held reason outside this set is routine queueing, never something waiting on the operator.
const HELD_KINDS: ReadonlySet<TickHeld['reason']> = new Set(['conflicting', 'cycle-cap'])

// The budget gate's other note kinds are routine; only these two ever need the operator.
const BUDGET_KINDS: ReadonlySet<BudgetNote['kind']> = new Set(['escalated', 'escalation-failed'])

function compareByRepoThenNumber(a: NeedsYouItem, b: NeedsYouItem, displayNameOf: ReadonlyMap<RepoId, string>): number {
  const nameA = a.repoId !== null ? (displayNameOf.get(a.repoId) ?? '') : ''
  const nameB = b.repoId !== null ? (displayNameOf.get(b.repoId) ?? '') : ''
  if (nameA !== nameB) return nameA < nameB ? -1 : 1
  return (b.number ?? 0) - (a.number ?? 0)
}

function compareItems(a: NeedsYouItem, b: NeedsYouItem, displayNameOf: ReadonlyMap<RepoId, string>): number {
  const atA = a.at !== null ? Date.parse(a.at) : null
  const atB = b.at !== null ? Date.parse(b.at) : null
  if (atA !== null && atB !== null) return atA === atB ? compareByRepoThenNumber(a, b, displayNameOf) : atB - atA
  if (atA !== null) return -1
  if (atB !== null) return 1

  return compareByRepoThenNumber(a, b, displayNameOf)
}

function latest(instants: readonly string[]): string | null {
  const parsed = instants.filter((at) => !Number.isNaN(Date.parse(at))).sort((a, b) => Date.parse(b) - Date.parse(a))
  return parsed[0] ?? null
}

/** Every usage-limit entry across repositories is one line: the sessions wait on the same reset. */
function usageLimitItem(entries: readonly InterruptedStage[], repoNames: ReadonlyMap<RepoId, string>): NeedsYouItem | null {
  if (entries.length === 0) return null
  return {
    kind: 'usage-limit',
    repoId: null,
    repo: null,
    number: null,
    title: null,
    url: null,
    ticket: null,
    at: latest(entries.map((entry) => entry.interruptedAt)),
    matchedRow: null,
    entries,
    repoNames,
    resetsAt: latest(entries.flatMap((entry) => (entry.resetsAt === null ? [] : [entry.resetsAt]))),
  }
}

/** One entry per (repoId, number, kind), newest `at` first where known, then by repo then number descending. Session and dispatch kinds keep their own event time; row kinds and held/stalled/budget/half-labelled fall back to the matched item's `updatedAt`, or `null` when there is no matched row. `sessions` is `session:list`'s own read — `[]` when the caller has none (the empty default keeps every pre-existing call site byte-identical). */
export function needsYouItems(snapshot: BoardSnapshot, now: Date, sessions: readonly HostedSessionSnapshot[] = []): readonly NeedsYouItem[] {
  const { rows } = projectBoard({ snapshot, now, sessions })
  // Both of a ticket's numbers resolve to its one row, so a session or note on the pull request still lands on the ticket.
  const rowByKey = new Map<string, BoardItemRow>(
    rows.flatMap((row) => [row.ticket.issue, row.ticket.pullRequest].filter((member) => member !== null).map((member): [string, BoardItemRow] => [rowKey(row.item.repoId, member.number), row])),
  )
  const viewerByRepo = new Map<RepoId, string | null>(readyRepositories(snapshot).map((repo) => [repo.repoId, repo.viewer]))
  const displayNameOf = new Map<RepoId, string>(readyRepositories(snapshot).map((repo) => [repo.repoId, repo.displayName]))

  const items: NeedsYouItem[] = []

  for (const session of sessions) {
    if (session.stage === null || session.repoId === null) continue
    const oldest = [...session.pendingPermissions].sort((a, b) => a.requestedAt.localeCompare(b.requestedAt))[0]
    if (oldest === undefined || oldest.interaction?.kind !== 'question') continue
    const matched = rowByKey.get(rowKey(session.repoId, session.stage.number)) ?? null
    items.push({
      kind: 'stage-question',
      repoId: session.repoId,
      repo: matched?.item.repo ?? null,
      number: session.stage.number,
      title: matched?.item.title ?? null,
      url: matched?.item.url ?? null,
      ticket: matched?.ticket.ref ?? null,
      at: oldest.requestedAt,
      matchedRow: matched,
      sessionKey: session.sessionKey,
      permissionId: oldest.permissionId,
      questions: oldest.interaction.questions,
    })
  }

  for (const session of sessions) {
    if (session.stage === null || session.repoId === null || !isRunningSession(session.phase)) continue
    const matched = rowByKey.get(rowKey(session.repoId, session.stage.number)) ?? null
    for (const permission of session.pendingPermissions) {
      if (permission.protectedPath === null || permission.interaction !== null) continue
      items.push({
        kind: 'stage-approval',
        repoId: session.repoId,
        repo: matched?.item.repo ?? null,
        number: session.stage.number,
        title: matched?.item.title ?? null,
        url: matched?.item.url ?? null,
        ticket: matched?.ticket.ref ?? null,
        at: permission.requestedAt,
        matchedRow: matched,
        sessionKey: session.sessionKey,
        permissionId: permission.permissionId,
        agent: session.stage.agent,
        toolName: permission.toolName,
        path: permission.protectedPath,
        agentReason: permission.agentReason,
        counts: editCountsOf(permission.toolName, permission.input),
      })
    }
  }

  for (const session of sessions) {
    if (session.stage !== null || !isRunningSession(session.phase)) continue
    const plain = session.pendingPermissions.filter((permission) => permission.interaction === null).sort((a, b) => a.requestedAt.localeCompare(b.requestedAt) || a.permissionId.localeCompare(b.permissionId))
    const oldest = plain[0]
    if (oldest === undefined) continue
    items.push({
      kind: 'session-permission',
      repoId: session.repoId,
      repo: (session.repoId !== null ? displayNameOf.get(session.repoId) : undefined) ?? folderLabel(session.workspace.folder),
      number: null,
      title: null,
      url: null,
      ticket: null,
      at: oldest.requestedAt,
      matchedRow: null,
      sessionKey: session.sessionKey,
      permissionId: oldest.permissionId,
      session: sessionTitle(session),
      permission: oldest,
      root: session.workspace.worktree?.path ?? session.workspace.folder,
      waiting: plain.length,
    })
  }

  for (const session of sessions) {
    if (session.flow === null || session.repoId === null) continue
    const oldest = [...session.pendingPermissions].filter((permission) => permission.interaction !== null).sort((a, b) => a.requestedAt.localeCompare(b.requestedAt))[0]
    if (oldest?.interaction === null || oldest?.interaction === undefined) continue
    items.push({
      kind: 'flow-waiting',
      repoId: session.repoId,
      repo: null,
      number: null,
      title: null,
      url: null,
      ticket: null,
      at: oldest.requestedAt,
      matchedRow: null,
      sessionKey: session.sessionKey,
      permissionId: oldest.permissionId,
      flowLabel: session.flow.label,
      subject: session.flow.subject,
      waitingOn: oldest.interaction.kind,
      question: oldest.interaction.kind === 'question' ? (oldest.interaction.questions[0]?.question ?? null) : null,    })
  }

  const usageLimited: InterruptedStage[] = []

  for (const dispatch of snapshot.dispatch) {
    if (dispatch.owner === 'app' && dispatch.state.kind === 'active') {
      for (const { record, attempts } of failingDispatches(dispatch.state.recent)) {
        const matched = rowByKey.get(rowKey(dispatch.repoId, record.number)) ?? null
        if (matched === null || matched.item.ticket === null || !stageRunsAgent(matched.item.ticket.stage, record.agent)) continue
        items.push({
          kind: 'dispatch-failed',
          repoId: dispatch.repoId,
          repo: matched.item.repo,
          number: record.number,
          title: matched.item.title,
          url: matched.item.url,
          ticket: matched.ticket.ref,
          at: record.at,
          matchedRow: matched,
          record,
          attempts,
        })
      }
    }
    for (const interrupted of dispatch.interrupted) {
      if (interrupted.reason === 'usage-limit') {
        usageLimited.push(interrupted)
        continue
      }
      const matched = rowByKey.get(rowKey(dispatch.repoId, interrupted.number)) ?? null
      items.push({
        kind: interrupted.reason === 'cleanup-failed' ? 'worktree-leftover' : 'stage-interrupted',
        repoId: dispatch.repoId,
        repo: matched?.item.repo ?? null,
        number: interrupted.number,
        title: matched?.item.title ?? null,
        url: matched?.item.url ?? null,
        ticket: matched?.ticket.ref ?? null,
        at: interrupted.interruptedAt,
        matchedRow: matched,
        interrupted,
      })
    }
  }

  const usageLimit = usageLimitItem(usageLimited, displayNameOf)
  if (usageLimit !== null) items.push(usageLimit)

  // For plan sessions that are showing the plan-review card, map rowKey → { sessionKey, permissionId }
  // so the plan-review item can open the live session directly.
  const planSessionByKey = new Map<string, { readonly sessionKey: SessionKey; readonly permissionId: string }>()
  for (const session of sessions) {
    if (session.stage === null || session.repoId === null || session.stage.agent !== 'plan') continue
    const planReviewPermission = session.pendingPermissions.find((p) => p.interaction?.kind === 'plan-review')
    if (planReviewPermission === undefined) continue
    planSessionByKey.set(rowKey(session.repoId, session.stage.number), { sessionKey: session.sessionKey, permissionId: planReviewPermission.permissionId })
  }

  for (const row of rows) {
    const kind = needsYouKindOf(ticketViewOfItem(row.item), row.autoApproving)
    if (kind === null) continue
    const viewer = viewerByRepo.get(row.item.repoId) ?? null
    if (viewer !== null && !row.item.assignees.includes(viewer)) continue
    if (kind === 'plan-review') {
      const planSession = planSessionByKey.get(rowKey(row.item.repoId, row.item.number))
      items.push({ kind, repoId: row.item.repoId, repo: row.item.repo, number: row.item.number, title: row.item.title, url: row.item.url, ticket: row.ticket.ref, at: row.item.updatedAt, matchedRow: row, row, sessionKey: planSession?.sessionKey, permissionId: planSession?.permissionId })
    } else if (kind === 'needs-human') {
      // A reason-less escalation has no way forward — reclassify it as stuck-ticket so it lands in the
      // Stuck group instead of Escalated, and doesn't appear alongside escalations that have a reason.
      const hasReason = escalationOf(row.item.comments).reason !== null
      if (isStuckTicket(row.view, hasReason)) {
        items.push({ kind: 'stuck-ticket', repoId: row.item.repoId, repo: row.item.repo, number: row.item.number, title: row.item.title, url: row.item.url, ticket: row.ticket.ref, at: row.item.updatedAt, matchedRow: row })
      } else {
        items.push({ kind, repoId: row.item.repoId, repo: row.item.repo, number: row.item.number, title: row.item.title, url: row.item.url, ticket: row.ticket.ref, at: row.item.updatedAt, matchedRow: row, row })
      }
    } else {
      items.push({ kind, repoId: row.item.repoId, repo: row.item.repo, number: row.item.number, title: row.item.title, url: row.item.url, ticket: row.ticket.ref, at: row.item.updatedAt, matchedRow: row, row })
    }
  }

  for (const report of snapshot.tick) {
    for (const held of report.held) {
      if (!HELD_KINDS.has(held.reason)) continue
      const matched = rowByKey.get(rowKey(report.repoId, held.number)) ?? null
      items.push({
        kind: 'held',
        repoId: report.repoId,
        repo: matched?.item.repo ?? report.displayName,
        number: held.number,
        title: matched?.item.title ?? null,
        url: matched?.item.url ?? null,
        ticket: matched?.ticket.ref ?? null,
        at: matched?.item.updatedAt ?? null,
        matchedRow: matched,
        held,
      })
    }
    for (const claim of report.claims) {
      if (claim.class !== 'stalled-confirmed') continue
      const matched = rowByKey.get(rowKey(report.repoId, claim.number)) ?? null
      items.push({
        kind: 'stalled',
        repoId: report.repoId,
        repo: matched?.item.repo ?? report.displayName,
        number: claim.number,
        title: matched?.item.title ?? null,
        url: matched?.item.url ?? null,
        ticket: matched?.ticket.ref ?? null,
        at: matched?.item.updatedAt ?? null,
        matchedRow: matched,
        claim,
      })
    }
  }

  for (const dispatch of snapshot.dispatch) {
    if (dispatch.owner !== 'app') continue
    for (const failure of dispatch.stackLinks) {
      const matched = rowByKey.get(rowKey(dispatch.repoId, failure.number)) ?? null
      items.push({
        kind: 'stack-unlinked',
        repoId: dispatch.repoId,
        repo: matched?.item.repo ?? null,
        number: failure.number,
        title: matched?.item.title ?? null,
        url: matched?.item.url ?? null,
        ticket: matched?.ticket.ref ?? null,
        at: failure.at,
        matchedRow: matched,
        failure,
      })
    }
  }

  for (const dispatch of snapshot.dispatch) {
    if (dispatch.budget === null) continue
    for (const note of dispatch.budget.notes) {
      if (!BUDGET_KINDS.has(note.kind)) continue
      const matched = rowByKey.get(rowKey(dispatch.repoId, note.number)) ?? null
      items.push({
        kind: 'budget',
        repoId: dispatch.repoId,
        repo: matched?.item.repo ?? null,
        number: note.number,
        title: matched?.item.title ?? null,
        url: matched?.item.url ?? null,
        ticket: matched?.ticket.ref ?? null,
        at: matched?.item.updatedAt ?? null,
        matchedRow: matched,
        note,
      })
    }
  }

  for (const report of snapshot.tick) {
    for (const repair of report.labelRepairs) {
      const matched = rowByKey.get(rowKey(report.repoId, repair.number)) ?? null
      items.push({
        kind: 'half-labelled',
        repoId: report.repoId,
        repo: matched?.item.repo ?? report.displayName,
        number: repair.number,
        title: matched?.item.title ?? null,
        url: matched?.item.url ?? null,
        ticket: matched?.ticket.ref ?? null,
        at: matched?.item.updatedAt ?? null,
        matchedRow: matched,
        repair,
      })
    }
  }

  // Stuck-repo detection: iterate every ready repository and report any that is effectively paused
  // while tickets are queued behind it.
  const ownerByRepo = new Map(snapshot.dispatch.map((d) => [d.repoId, d.owner]))
  const storeUnreadable = snapshot.runStates.store.kind === 'unreadable'
  for (const repo of readyRepositories(snapshot)) {
    const repoRunEntry = snapshot.runStates.repositories.find((r) => r.repoId === repo.repoId)
    const runState = repoRunEntry?.state ?? null
    const owner = ownerByRepo.get(repo.repoId) ?? null
    const ownerUnreadable = owner === 'unreadable'
    const queuedRows = rows.filter((r) => r.item.repoId === repo.repoId && r.view.status.kind === 'queued')
    const cause = stuckRepo({ runState, storeUnreadable: storeUnreadable || ownerUnreadable, owner, queued: queuedRows.length })
    if (cause === null) continue
    const since = repoRunEntry?.since ?? null
    const oldestQueuedAt = queuedRows.reduce<string | null>((min, r) => r.item.updatedAt !== null && (min === null || r.item.updatedAt < min) ? r.item.updatedAt : min, null)
    items.push({ kind: 'stuck-repo', repoId: repo.repoId, repo: repo.displayName, number: null, title: null, url: null, ticket: null, at: since ?? oldestQueuedAt, matchedRow: null, cause, queued: queuedRows.length })
  }

  return items.sort((a, b) => compareItems(a, b, displayNameOf))
}

export function needsYouCount(items: readonly NeedsYouItem[]): number {
  return items.length
}

/** A usage-limit item has no repo of its own, so it belongs to every repository with an entry in it; a folder session's permission belongs to every repository. */
export function belongsToRepo(item: NeedsYouItem, repoId: RepoId): boolean {
  if (item.kind === 'usage-limit') return item.entries.some((entry) => entry.repoId === repoId)
  if (item.kind === 'session-permission' && item.repoId === null) return true
  return item.repoId === repoId
}

export function repoNeedsYou(items: readonly NeedsYouItem[], repoId: RepoId): number {
  return items.filter((item) => belongsToRepo(item, repoId)).length
}
