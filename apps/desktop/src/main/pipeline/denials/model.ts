// Pure denial-ledger arithmetic: counting, the recent-hit cap, and the read order.
import type { DenialLedgerRead } from '@/types/denial-ledger'
import { DENIAL_LEDGER_VERSION, RECENT_HIT_LIMIT } from '@/utils/pipeline/denial-ledger'
import type { DenialHit, DenialLedgerEntry, DenialLedgerFile } from '@/utils/pipeline/denial-ledger'
import type { RepoId } from '@/utils/repos'

type Entries = Readonly<Record<string, DenialLedgerEntry>>

export function emptyLedger(): DenialLedgerFile {
  return { version: DENIAL_LEDGER_VERSION, repositories: {} }
}

function latestFields(hit: DenialHit): Pick<DenialLedgerEntry, 'at' | 'toolName' | 'inputSummary' | 'agent' | 'number'> {
  return { at: hit.at, toolName: hit.toolName, inputSummary: hit.inputSummary, agent: hit.agent, number: hit.number }
}

/** A new rule starts at one; an existing rule counts up, and an older hit never overwrites the newer latest fields. */
export function recordHit(entries: Entries | undefined, rule: string, hit: DenialHit): Entries {
  const existing = entries?.[rule]
  const next: DenialLedgerEntry =
    existing === undefined
      ? { ...latestFields(hit), rule, count: 1, firstSeenAt: hit.at, lastSeenAt: hit.at, recent: [hit] }
      : {
          ...(hit.at >= existing.lastSeenAt ? latestFields(hit) : latestFields(existing)),
          rule,
          count: existing.count + 1,
          firstSeenAt: hit.at < existing.firstSeenAt ? hit.at : existing.firstSeenAt,
          lastSeenAt: hit.at > existing.lastSeenAt ? hit.at : existing.lastSeenAt,
          recent: [...existing.recent, hit].sort((a, b) => a.at.localeCompare(b.at)).slice(-RECENT_HIT_LIMIT),
        }
  return { ...entries, [rule]: next }
}

/** Repositories by id, each one's entries newest first. */
export function ledgerView(file: DenialLedgerFile): DenialLedgerRead['repositories'] {
  return Object.entries(file.repositories)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([repoId, entries]) => ({ repoId: repoId as RepoId, entries: Object.values(entries).sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt)) }))
}
