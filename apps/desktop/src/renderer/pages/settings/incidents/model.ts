// The one incident group/record → row mapping — pure, no DOM.
import { BUCKET_LABEL, exportedToast, exportFailedToast, failureCopy, INVOKE_ERROR, LIST_ERROR, reposCount } from '@/renderer/pages/settings/incidents/copy'
import { shortRepo } from '@/renderer/pages/settings/audit/model'
import { STAGE_AGENT_NAMES } from '@/renderer/pipeline/copy'
import { okDependency, optionalDependency } from '@/renderer/components/readiness'
import type { Dependency, QueryLike } from '@/renderer/components/readiness'
import type { PillStatus } from '@/types/components'
import type { ActionOutput, ReposListResponse } from '@/types/ipc'
import type { IncidentBucket, IncidentExportResult, IncidentGroup, IncidentGroupRow, IncidentRecord } from '@/types/incidents'
import type { ActionToast } from '@/types/toast'

/** Red means the operator is needed; every other bucket is port handling something. */
export const BUCKET_TONE: Readonly<Record<IncidentBucket, PillStatus>> = {
  'stale-snapshot': 'idle',
  'duplicate-head': 'idle',
  'existing-work': 'idle',
  'refused-write': 'idle',
  escalation: 'danger',
  'liveness-reset': 'idle',
  'launch-failed': 'danger',
  'leftover-worktree': 'idle',
  'network-interrupt': 'idle',
  unknown: 'idle',
}

const STAGE_LABELS: Readonly<Record<string, string>> = { ...STAGE_AGENT_NAMES, needsHuman: 'Needs you', blocked: 'Blocked', stack: 'Stack' }

export function stageLabel(stage: string): string {
  return STAGE_LABELS[stage] ?? stage
}

const TICKETS_SHOWN = 2

export function ticketsShortOf(group: Pick<IncidentGroup, 'items' | 'droppedItems'>): string {
  const shown = group.items.slice(0, TICKETS_SHOWN).map((item) => `#${String(item.number)}`)
  const more = group.items.length - shown.length + group.droppedItems
  return more > 0 ? [...shown, `+${String(more)}`].join(' ') : shown.join(' ')
}

export function repoOf(group: Pick<IncidentGroup, 'items'>): string {
  const repos = [...new Set(group.items.map((item) => item.repo))]
  return repos.length === 1 ? shortRepo(repos[0] ?? '') : reposCount(repos.length)
}

export function incidentsDependencies(incidents: QueryLike<ActionOutput<'incidents.groups'>>, repos: QueryLike<ReposListResponse>): readonly Dependency[] {
  return [okDependency(incidents, (data) => failureCopy(data.kind, data.message), () => INVOKE_ERROR), optionalDependency(repos)]
}

export function incidentRecordsDependency(list: QueryLike<ActionOutput<'incidents.list'>>): Dependency {
  return okDependency(list, (data) => failureCopy(data.kind, data.message), () => LIST_ERROR)
}

interface IncidentRecordRow {
  readonly key: string
  readonly at: string
  readonly ticket: string
  readonly action: string
  readonly outcome: string
  /** `<observed> → <at write time>`, only when both heads were recorded. */
  readonly heads: string | null
}

const SHA_LENGTH = 7

function shortSha(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value.slice(0, SHA_LENGTH) : null
}

function ticketsOf(group: IncidentGroup): string {
  const numbers = group.items.map((item) => `#${String(item.number)}`)
  const repos = [...new Set(group.items.map((item) => item.repo))]
  const more = group.droppedItems > 0 ? [`+${String(group.droppedItems)} more`] : []
  return [...numbers, ...more, ...repos].join(' ')
}

export function exportToast(result: IncidentExportResult): ActionToast | null {
  if (result.ok) return { tone: 'success', title: exportedToast(result.path), description: null, action: null, cancel: null }
  if (result.kind === 'cancelled') return null
  return { tone: 'error', title: exportFailedToast(result.message), description: null, action: null, cancel: null }
}

/** Groups arrive newest-first from main. */
export function groupRows(groups: readonly IncidentGroup[]): readonly IncidentGroupRow[] {
  return groups.map((group) => ({
    signature: group.signature,
    bucketId: group.bucket,
    bucket: BUCKET_LABEL[group.bucket],
    tone: BUCKET_TONE[group.bucket],
    repo: repoOf(group),
    stage: stageLabel(group.stage),
    condition: group.condition,
    count: group.count,
    firstAt: group.firstAt,
    lastAt: group.lastAt,
    tickets: ticketsOf(group),
    ticketsShort: ticketsShortOf(group),
  }))
}

export function recordRow(record: IncidentRecord): IncidentRecordRow {
  const observed = shortSha(record.inputs.observedHead)
  const writeHead = shortSha(record.inputs.writeHead)
  return {
    key: record.id,
    at: record.at,
    ticket: `#${String(record.number)}`,
    action: record.decision.action,
    outcome: record.outcome?.kind ?? 'not written',
    heads: observed !== null && writeHead !== null ? `${observed} → ${writeHead}` : null,
  }
}
