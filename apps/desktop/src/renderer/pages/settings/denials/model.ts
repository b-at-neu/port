// The denial ledger and guard-log → row mappings for the Denials view — pure, no DOM.
import type { DenialLedgerRead, DenialRowView, DenialSort } from '@/types/denial-ledger'
import type { DenialLedgerEntry } from '@/utils/pipeline/denial-ledger'
import type { BoardSnapshot } from '@/types/board'
import type { ActorGroup, ShapeGroup } from '@/types/local'
import type { StageAgent } from '@/types/tick'
import { queryDependency, snapshotDependency } from '@/renderer/components/readiness'
import type { Dependency, QueryLike } from '@/renderer/components/readiness'
import { inspectDenials } from '@/renderer/pipeline/denials/inspect'
import { INVOKE_ERROR } from '@/renderer/pages/settings/denials/copy'
import type { RepoId } from '@/utils/repos'

type DenialInspection = ReturnType<typeof inspectDenials>

interface RepoOption {
  readonly repoId: RepoId
  readonly label: string
}

interface HitLine {
  readonly key: string
  readonly at: string
  readonly agent: StageAgent
  readonly ticket: string
  readonly toolName: string
  readonly inputSummary: string
}

type LedgerNotice = { readonly kind: 'error'; readonly message: string } | { readonly kind: 'reset' }

export interface RepoInspection {
  readonly repoId: RepoId
  readonly repoName: string
  readonly inspection: DenialInspection
}

export interface ShapeRowView {
  readonly key: string
  readonly repoId: RepoId
  readonly repoName: string
  readonly group: ShapeGroup
}

export interface ActorRowView {
  readonly key: string
  readonly repoId: RepoId
  readonly repoName: string
  readonly group: ActorGroup
}

interface RowOptions {
  readonly repoId: RepoId | null
  readonly sort: DenialSort
  readonly names: ReadonlyMap<RepoId, string>
}

/** Review and revise sessions work a pull request, so their number is a PR's. */
export function ticketRef(agent: StageAgent, number: number): string {
  return agent === 'review' || agent === 'revise' ? `PR#${String(number)}` : `#${String(number)}`
}

function compareRows(sort: DenialSort, a: DenialLedgerEntry, b: DenialLedgerEntry): number {
  const byLastSeen = b.lastSeenAt.localeCompare(a.lastSeenAt)
  const byCount = b.count - a.count
  const primary = sort === 'lastSeen' ? [byLastSeen, byCount] : [byCount, byLastSeen]
  return primary.find((order) => order !== 0) ?? a.rule.localeCompare(b.rule)
}

export function denialRows(read: DenialLedgerRead, options: RowOptions): readonly DenialRowView[] {
  return read.repositories
    .filter((repository) => options.repoId === null || repository.repoId === options.repoId)
    .flatMap((repository) =>
      repository.entries.map((entry) => ({
        key: JSON.stringify([repository.repoId, entry.rule]),
        repoId: repository.repoId,
        repoName: options.names.get(repository.repoId) ?? repository.repoId,
        stage: entry.agent,
        entry,
      })),
    )
    .sort((a, b) => compareRows(options.sort, a.entry, b.entry))
}

export function repoOptions(readyRepos: readonly { readonly id: RepoId; readonly config: { readonly repo: string } }[], read: DenialLedgerRead): readonly RepoOption[] {
  const registered = readyRepos.map((repo) => ({ repoId: repo.id, label: repo.config.repo }))
  const known = new Set(registered.map((option) => option.repoId))
  const unregistered = read.repositories.filter((repository) => !known.has(repository.repoId)).map((repository) => ({ repoId: repository.repoId, label: String(repository.repoId) }))
  return [...registered, ...unregistered].sort((a, b) => a.label.localeCompare(b.label))
}

/** Newest first; an entry stores its recent hits newest last. */
export function hitLines(entry: DenialLedgerEntry): readonly HitLine[] {
  return entry.recent
    .map((hit, index) => ({ key: `${hit.at}#${String(index)}`, at: hit.at, agent: hit.agent, ticket: ticketRef(hit.agent, hit.number), toolName: hit.toolName, inputSummary: hit.inputSummary }))
    .reverse()
}

export function notice(read: DenialLedgerRead): LedgerNotice | null {
  if (read.unreadable === null) return null
  return read.unreadable === 'reset' ? { kind: 'reset' } : { kind: 'error', message: read.unreadable }
}

/** One inspection per ready repository, or just the filtered one. */
export function repoInspections(snapshot: BoardSnapshot, repoId: RepoId | null): readonly RepoInspection[] {
  return snapshot.state.repositories.flatMap((repo) => {
    if (!repo.ok || (repoId !== null && repo.repoId !== repoId)) return []
    return [{ repoId: repo.repoId, repoName: repo.repo, inspection: inspectDenials({ read: repo.denials, sessions: snapshot.state.sessions }) }]
  })
}

type PresentInspection = Extract<DenialInspection, { ok: true; present: true }>

export function presentInspections(inspections: readonly RepoInspection[]): readonly (RepoInspection & { readonly inspection: PresentInspection })[] {
  return inspections.flatMap((entry) => (entry.inspection.ok && entry.inspection.present ? [{ ...entry, inspection: entry.inspection }] : []))
}

export function readFailures(inspections: readonly RepoInspection[]): readonly { readonly repoName: string; readonly path: string; readonly message: string }[] {
  return inspections.flatMap((entry) => (entry.inspection.ok ? [] : [{ repoName: entry.repoName, path: entry.inspection.path, message: entry.inspection.message }]))
}

function compareGroups(sort: DenialSort, a: { readonly counts: ShapeGroup['counts']; readonly lastSeen: string | null }, b: { readonly counts: ShapeGroup['counts']; readonly lastSeen: string | null }): number {
  const byLastSeen = (b.lastSeen ?? '').localeCompare(a.lastSeen ?? '')
  const byCount = b.counts.deny + b.counts.miss - (a.counts.deny + a.counts.miss)
  const primary = sort === 'lastSeen' ? [byLastSeen, byCount] : [byCount, byLastSeen]
  return primary.find((order) => order !== 0) ?? 0
}

export function commandRows(inspections: readonly RepoInspection[], sort: DenialSort): readonly ShapeRowView[] {
  return presentInspections(inspections)
    .flatMap((entry) => entry.inspection.byShape.map((group) => ({ key: JSON.stringify([entry.repoId, group.shape]), repoId: entry.repoId, repoName: entry.repoName, group })))
    .sort((a, b) => compareGroups(sort, a.group, b.group))
}

export function actorRows(inspections: readonly RepoInspection[], sort: DenialSort): readonly ActorRowView[] {
  return presentInspections(inspections)
    .flatMap((entry) => entry.inspection.byActor.map((group) => ({ key: JSON.stringify([entry.repoId, group.key]), repoId: entry.repoId, repoName: entry.repoName, group })))
    .sort((a, b) => compareGroups(sort, a.group, b.group))
}

export function ruleDependencies(ledger: QueryLike<DenialLedgerRead>): readonly Dependency[] {
  return [queryDependency(ledger, () => INVOKE_ERROR)]
}

export function snapshotDependencies(snapshot: QueryLike<BoardSnapshot>): readonly Dependency[] {
  return [snapshotDependency(snapshot)]
}
