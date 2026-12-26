// The one `AuditEntry` → row mapping — pure, no DOM.
import type { AuditEntry, AuditRowView, AuditTarget, LabelAuditEntry, PurgeAuditEntry, ReclaimAuditEntry } from '@/types/writes'
import { TERMINAL_OWNS_COPY } from '@/utils/pipeline/terminal-owns'
import type { ReleaseAuditEntry } from '@/types/release'
import type { TicketAuditEntry } from '@/types/ticket-writes'
import { isAdoptAuditEntry, isAllowAuditEntry, isAnalyzeAuditEntry, isBranchPushAuditEntry, isChecksProposeAuditEntry, isLabelAuditEntry, isLabelMigrationAuditEntry, isLabelsCreateAuditEntry, isLinearConnectAuditEntry, isPurgeAuditEntry, isReleaseAuditEntry, isRerunAuditEntry, isRetargetAuditEntry, isStackLinkAuditEntry, isTicketAuditEntry, isUpgradeAuditEntry } from '@/types/writes'
import type { ActionOutput, ReposListResponse } from '@/types/ipc'
import { okDependency, optionalDependency } from '@/renderer/components/readiness'
import type { Dependency, QueryLike } from '@/renderer/components/readiness'
import { mirrorReason } from '@/renderer/lib/mirror-reason'
import { INVOKE_ERROR, failureCopy } from '@/renderer/pages/settings/audit/copy'

export function auditDependencies(audit: QueryLike<ActionOutput<'audit.list'>>, repos: QueryLike<ReposListResponse>): readonly Dependency[] {
  return [okDependency(audit, (data) => failureCopy(data.kind, data.message), () => INVOKE_ERROR), optionalDependency(repos)]
}

type Outcome = AuditRowView['outcome']

const AUTOMATIC_ACTIONS: ReadonlySet<string> = new Set(['auto-approve-plan', 'branch-push', 'budget-escalate', 'mirror-merged', 'mirror-retry'])

export function actorOf(action: string): AuditRowView['actor'] {
  return AUTOMATIC_ACTIONS.has(action) || action.startsWith('observe-') ? 'port' : 'you'
}

function reclaimOutcome(result: ReclaimAuditEntry['result']): Outcome {
  switch (result) {
    case 'applied':
      return { tone: 'success', label: 'Applied' }
    case 'partial':
      return { tone: 'attention', label: 'Partial' }
    case 'failed':
      return { tone: 'danger', label: 'Failed' }
  }
}

function purgeOutcome(result: PurgeAuditEntry['result']): Outcome {
  switch (result) {
    case 'deleted':
      return { tone: 'success', label: 'Applied' }
    case 'refused':
      return { tone: 'attention', label: 'Refused' }
    case 'failed':
      return { tone: 'danger', label: 'Failed' }
  }
}

function labelOutcome(result: LabelAuditEntry['result']): Outcome {
  switch (result.kind) {
    case 'applied':
      return { tone: 'success', label: 'Applied' }
    case 'no-op':
      return { tone: 'idle', label: 'No change' }
    case 'precondition-failed':
      return { tone: 'danger', label: 'Conflict' }
    case 'write-failed':
    case 'verify-failed':
      return { tone: 'danger', label: 'Failed' }
    case 'state-unsaved':
      return { tone: 'danger', label: 'Not saved' }
    case 'mirror-failed':
      return { tone: 'attention', label: 'Label not updated' }
    case 'ownership-unreadable':
    case 'owned-by-terminal':
    case 'unresolvable-label':
    case 'item-unavailable':
      return { tone: 'attention', label: 'Refused' }
  }
}

function releaseOutcome(result: ReleaseAuditEntry['result']): Outcome {
  return result === 'applied' ? { tone: 'success', label: 'Applied' } : { tone: 'danger', label: 'Failed' }
}

function ticketOutcome(result: TicketAuditEntry['result']): Outcome {
  switch (result) {
    case 'applied':
      return { tone: 'success', label: 'Applied' }
    case 'refused':
      return { tone: 'attention', label: 'Refused' }
    case 'uncertain':
      return { tone: 'attention', label: 'May exist' }
    case 'failed':
      return { tone: 'danger', label: 'Failed' }
  }
}

function refusalText(entry: TicketAuditEntry): string {
  const key = entry.key ?? 'the ticket'
  const reason = entry.refusal
  if (reason === null) return entry.failure === null ? `Refused: ${key}.` : `Refused: ${entry.failure}.`
  switch (reason.kind) {
    case 'pipeline-label':
      return `Refused: ${key} is already in the pipeline (label ${reason.label}).`
    case 'port-marker':
      return `Refused: ${key} is already in the pipeline (port marker ${reason.label}).`
    case 'pipeline-record':
      return `Refused: ${key} is already in the pipeline (pipeline record).`
    case 'unverifiable':
      return `Refused: couldn't confirm ${key} is not in the pipeline — ${reason.message}.`
  }
}

function appliedText(entry: TicketAuditEntry): string {
  const key = entry.key ?? 'a ticket'
  const bytes = entry.bodyBytes === null ? null : `${entry.bodyBytes.toLocaleString('en-US')}-byte body`
  switch (entry.action) {
    case 'ticket-create':
      return bytes === null ? `Created ${key}.` : `Created ${key} (${bytes}).`
    case 'ticket-update': {
      const changed = [...(entry.titleChanged ? ['title'] : []), ...(bytes === null ? [] : [bytes])]
      return `Updated ${key} (${changed.join(', ')}).`
    }
    case 'ticket-link-parent':
      return `Linked ${key} under ${entry.relatedKey ?? 'its parent'}.`
    case 'ticket-block':
      return `Marked ${key} blocked by ${entry.relatedKey ?? 'a blocker'}.`
  }
}

const ATTEMPT: Readonly<Record<TicketAuditEntry['action'], string>> = {
  'ticket-create': 'Creating the ticket failed.',
  'ticket-update': 'Updating the ticket failed.',
  'ticket-link-parent': 'Linking the ticket under its parent failed.',
  'ticket-block': 'Marking the ticket blocked failed.',
}

function ticketDetail(entry: TicketAuditEntry): string {
  switch (entry.result) {
    case 'applied':
      return appliedText(entry)
    case 'refused':
      return refusalText(entry)
    case 'uncertain':
      return "The ticket may have been created, but its key couldn't be read back. Check the tracker before creating it again."
    case 'failed':
      return `${ATTEMPT[entry.action]} ${entry.failure ?? ''}`.trimEnd()
  }
}

export function outcomeOf(entry: AuditEntry): Outcome {
  if (isLabelAuditEntry(entry)) return labelOutcome(entry.result)
  if (isTicketAuditEntry(entry)) return ticketOutcome(entry.result)
  if (isPurgeAuditEntry(entry)) return purgeOutcome(entry.result)
  if (isAnalyzeAuditEntry(entry)) return releaseOutcome(entry.result === 'failed' ? 'failed' : 'applied')
  if (isAllowAuditEntry(entry) || isLinearConnectAuditEntry(entry) || isChecksProposeAuditEntry(entry) || isAdoptAuditEntry(entry) || isLabelsCreateAuditEntry(entry) || isUpgradeAuditEntry(entry) || isLabelMigrationAuditEntry(entry) || isRerunAuditEntry(entry) || isRetargetAuditEntry(entry) || isStackLinkAuditEntry(entry) || isBranchPushAuditEntry(entry)) return releaseOutcome(entry.result)
  return isReleaseAuditEntry(entry) ? releaseOutcome(entry.result) : reclaimOutcome(entry.result)
}

function quoted(arg: string): string {
  return /[\s'"]/.test(arg) ? `'${arg.replaceAll("'", "'\\''")}'` : arg
}

export function commandOf(call: readonly string[] | null): string | null {
  return call === null ? null : call.map(quoted).join(' ')
}

function listOf(values: readonly string[]): string {
  return values.length === 0 ? 'none' : values.join(', ')
}

function resultDetail(result: LabelAuditEntry['result']): string | null {
  switch (result.kind) {
    case 'precondition-failed':
      return result.conflict.kind === 'precondition-failed' ? `Expected labels ${listOf(result.conflict.expected)}; found ${listOf(result.conflict.observed)}.` : null
    case 'write-failed':
      return `${result.classification}: ${result.stderr.split('\n')[0] ?? ''}`.trimEnd()
    case 'verify-failed':
      return result.message
    case 'state-unsaved':
      return `Port couldn't save its pipeline state: ${result.message}`
    case 'mirror-failed':
      return mirrorReason(result.mirror)
    case 'ownership-unreadable':
      return `Couldn't read ${result.path}: ${result.message}`
    case 'owned-by-terminal':
      return TERMINAL_OWNS_COPY
    case 'unresolvable-label':
      return `No label is configured for ${result.keys.join(', ')}.`
    case 'item-unavailable':
      return "The item couldn't be read."
    case 'applied':
    case 'no-op':
      return null
  }
}

export function detailOf(entry: AuditEntry): string | null {
  if (isTicketAuditEntry(entry)) return ticketDetail(entry)
  if (isPurgeAuditEntry(entry)) return entry.failure === null ? `Directory ${entry.path}.` : `Directory ${entry.path}. ${entry.failure}`
  if (isAllowAuditEntry(entry)) return entry.failure === null ? `Allow ${entry.rule}.` : `Allow ${entry.rule}. ${entry.failure}`
  if (isLinearConnectAuditEntry(entry)) return entry.failure === null ? `Connect Linear team ${entry.team}.` : `Connect Linear team ${entry.team}. ${entry.failure}`
  if (isChecksProposeAuditEntry(entry)) return entry.failure === null ? `Update checks: opened #${String(entry.number)}.` : `Update checks. ${entry.failure}`
  if (isLabelMigrationAuditEntry(entry)) return entry.failure === null ? `Label migration: ${entry.op} ${entry.target}.` : `Label migration: ${entry.op} ${entry.target}. ${entry.failure}`
  if (isAdoptAuditEntry(entry)) {
    const adopted = entry.number === null ? 'Adopt port.' : `Adopt port: created ${String(entry.githubLabels.length)} labels, opened #${String(entry.number)}.`
    return entry.failure === null ? adopted : `Adopt port. ${entry.failure}`
  }
  if (isLabelsCreateAuditEntry(entry)) {
    const created = entry.created.length === 0 ? 'none' : entry.created.join(', ')
    return entry.failure === null ? `Created labels: ${created}.` : `Created ${created}; failed: ${entry.failure}`
  }
  if (isUpgradeAuditEntry(entry)) {
    const upgraded = `Upgrade port config to ${entry.to}`
    return entry.failure === null ? `${upgraded}: opened #${String(entry.number)}.` : `${upgraded}. ${entry.failure}`
  }
  if (isAnalyzeAuditEntry(entry)) {
    const what = entry.action === 'analyze-commit' ? 'committed to' : 'opened'
    return entry.failure === null ? `Analyze: ${what} #${String(entry.number)}.` : `Analyze: failed. ${entry.failure}`
  }
  if (isRerunAuditEntry(entry)) return entry.failure === null ? `Re-ran ${entry.check} on PR #${String(entry.number)}.` : `Re-ran ${entry.check} on PR #${String(entry.number)}. ${entry.failure}`
  if (isRetargetAuditEntry(entry)) {
    const moved = `Moved PR #${String(entry.number)} onto ${entry.base} after #${String(entry.closed)} closed.`
    return entry.failure === null ? moved : `${moved} ${entry.failure}`
  }
  if (isStackLinkAuditEntry(entry)) {
    const linked = `Linked PR #${String(entry.number)} into a stack above #${String(entry.base)}.`
    return entry.failure === null ? linked : `${linked} ${entry.failure}`
  }
  if (isReleaseAuditEntry(entry)) return entry.failure === null ? `Release v${entry.version}.` : `Release v${entry.version}. ${entry.failure}`
  if (isBranchPushAuditEntry(entry)) {
    if (entry.failure !== null) return `Push to ${entry.branch} failed. ${entry.failure}`
    const pushed = `Pushed ${String(entry.commits)} ${entry.commits === 1 ? 'commit' : 'commits'} to ${entry.branch}`
    return entry.forced ? `${pushed}, replacing its history.` : `${pushed}.`
  }
  if (!isLabelAuditEntry(entry)) {
    const counts = `Removed ${String(entry.removed.length)}, failed ${String(entry.failed.length)}.`
    return entry.result === 'applied' ? null : entry.failure === null ? counts : `${counts} ${entry.failure}`
  }
  const fromResult = resultDetail(entry.result)
  if (fromResult !== null) return fromResult
  return entry.commentBytes === null ? null : `Comment of ${String(entry.commentBytes)} bytes.`
}

export function ticketOf(entry: AuditEntry): string | null {
  if (isLabelAuditEntry(entry)) return entry.kind === 'issue' ? `#${String(entry.number)}` : null
  if (isTicketAuditEntry(entry)) return entry.key ?? (entry.number === null ? null : `#${String(entry.number)}`)
  if (entry.action === 'worktree-reclaim') return entry.issue === null ? null : `#${String(entry.issue)}`
  return null
}

export function targetOf(entry: AuditEntry): AuditTarget {
  if (isLabelAuditEntry(entry)) return entry.kind === 'issue' ? { kind: 'ticket' } : { kind: 'pull-request', number: entry.number }
  if (isTicketAuditEntry(entry)) return { kind: 'ticket' }
  if (entry.action === 'worktree-reclaim' || isPurgeAuditEntry(entry)) return { kind: 'worktree' }
  if (isRerunAuditEntry(entry) || isRetargetAuditEntry(entry) || isStackLinkAuditEntry(entry)) return { kind: 'pull-request', number: entry.number }
  if (isAnalyzeAuditEntry(entry) || isChecksProposeAuditEntry(entry)) return entry.number === null ? { kind: 'repository' } : { kind: 'pull-request', number: entry.number }
  return isReleaseAuditEntry(entry) ? { kind: 'release' } : { kind: 'repository' }
}

export const RESULT_FILTERS = ['all', 'success', 'attention', 'danger', 'idle'] as const
export type ResultFilter = (typeof RESULT_FILTERS)[number]

export function matchesResult(row: Pick<AuditRowView, 'outcome'>, filter: ResultFilter): boolean {
  return filter === 'all' || row.outcome.tone === filter
}

export function shortRepo(repo: string): string {
  return repo.split('/').pop() ?? repo
}

function rowOf(entry: AuditEntry, index: number): AuditRowView {
  return {
    key: `${String(index)}-${entry.at}`,
    at: entry.at,
    repo: entry.repo,
    repoId: entry.repoId,
    ticket: ticketOf(entry),
    target: targetOf(entry),
    actor: actorOf(entry.action),
    action: entry.action,
    outcome: outcomeOf(entry),
    command: commandOf(entry.call),
    detail: detailOf(entry),
  }
}

/** The read is oldest-first; the screen shows newest-first. */
export function auditRows(entries: readonly AuditEntry[]): readonly AuditRowView[] {
  return entries.map(rowOf).reverse()
}
