// The daily usage snapshot as pure functions: when one is due, and its bucketed properties. Only counts and sums go in, so no identifier can come out.
import { PHASE_KEYS } from '@/types/board'
import type { RepoCompatibility, ResolvedRepoConfig } from '@/utils/repos'
import type { StageAgent } from '@/types/tick'
import type { TrackProps } from '@/types/telemetry'
import { STAGE_AGENTS } from '@/utils/pipeline/ticket'
import type { Stage, Status } from '@/utils/pipeline/ticket'
import { phaseOf, ticketViewOf } from '@/utils/pipeline/stages'
import { COST_BUCKETS, COUNT_BUCKETS, TOKEN_BUCKETS, bucketOf } from '@/utils/telemetry/properties'

export const SNAPSHOT_INTERVAL_MS = 24 * 60 * 60 * 1000

/** Due with no earlier send, a full interval after it, or when it lies in the future — a clock that moved backwards must not mute the snapshot. */
export function snapshotDue(lastSentAt: string | null, now: Date): boolean {
  if (lastSentAt === null) return true
  const elapsed = now.getTime() - Date.parse(lastSentAt)
  return elapsed >= SNAPSHOT_INTERVAL_MS || elapsed < 0
}

export function snapshotWindowStart(now: Date): Date {
  return new Date(now.getTime() - SNAPSHOT_INTERVAL_MS)
}

interface SnapshotInput {
  readonly repositories: number
  readonly tickets: readonly { readonly stage: Stage; readonly status: Status }[]
  readonly sessionStarts: readonly string[]
  readonly usage: readonly { readonly agent: StageAgent | null; readonly costUsd: number | null; readonly tokens: number | null }[]
  readonly now: Date
}

interface RepositoryInput {
  readonly config: Pick<ResolvedRepoConfig, 'tracker' | 'branches' | 'modules'>
  readonly compatibility?: RepoCompatibility | undefined
}

/** Enums and booleans only, so nothing that names the repository is reachable from the input type. */
export function repositorySnapshotProps({ config, compatibility }: RepositoryInput): TrackProps<'repository_snapshot'> {
  return {
    tracker: config.tracker ?? 'github',
    branches: config.branches.production === null ? 'single' : 'two',
    approval_gate: config.modules.approvalGate,
    module_release: config.modules.release,
    module_scope: config.modules.scope,
    compatibility: compatibility?.state ?? null,
  }
}

export function snapshotProps(input: SnapshotInput): TrackProps<'usage_snapshot'> {
  const windowStart = snapshotWindowStart(input.now).getTime()
  const props: Record<string, string> = {
    repositories: bucketOf(COUNT_BUCKETS, input.repositories),
    sessions_last_day: bucketOf(COUNT_BUCKETS, input.sessionStarts.filter((startedAt) => Date.parse(startedAt) >= windowStart).length),
  }

  const perPhase = new Map<string, number>(PHASE_KEYS.map((phase) => [phase, 0]))
  for (const ticket of input.tickets) {
    if (ticket.status.kind === 'done') continue
    const phase = phaseOf(ticketViewOf(ticket))
    if (phase !== null) perPhase.set(phase, (perPhase.get(phase) ?? 0) + 1)
  }
  for (const [phase, n] of perPhase) props[`tickets_${phase}`] = bucketOf(COUNT_BUCKETS, n)

  for (const agent of STAGE_AGENTS) {
    let cost = 0
    let tokens = 0
    for (const record of input.usage) {
      if (record.agent !== agent) continue
      cost += record.costUsd ?? 0
      tokens += record.tokens ?? 0
    }
    props[`cost_${agent}`] = bucketOf(COST_BUCKETS, cost)
    props[`tokens_${agent}`] = bucketOf(TOKEN_BUCKETS, tokens)
  }
  return props as TrackProps<'usage_snapshot'>
}
