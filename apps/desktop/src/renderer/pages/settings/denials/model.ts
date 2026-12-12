// The one denial ledger → row mapping — pure, no DOM.
import type { DenialLedgerRead, DenialRowView, DenialSort } from '@/types/denial-ledger'
import type { DenialLedgerEntry } from '@/utils/pipeline/denial-ledger'
import type { StageAgent } from '@/types/tick'
import type { RepoId } from '@/utils/repos'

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

export function denialRows(read: DenialLedgerRead, options: { readonly repoId: RepoId | null; readonly sort: DenialSort; readonly names: ReadonlyMap<RepoId, string> }): readonly DenialRowView[] {
  return read.repositories
    .filter((repository) => options.repoId === null || repository.repoId === options.repoId)
    .flatMap((repository) =>
      repository.entries.map((entry) => ({
        key: JSON.stringify([repository.repoId, entry.rule]),
        repoId: repository.repoId,
        repoName: options.names.get(repository.repoId) ?? repository.repoId,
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
