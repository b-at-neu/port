// Pure connection overview — one line per connection, shared by the Connections tab and the
// status popover. A check that could not run is never shown as healthy.
import type { QueryObserverResult } from '@tanstack/react-query'
import type { BoardSnapshot } from '@/types/board'
import { RATE_LIMIT_FLOOR } from '@/types/board'
import type { GhStatus } from '@/types/gh'
import type { RuntimePreflight } from '@/types/runtime'
import type { ConnectionLine } from '@/types/settings'
import type { TokenServiceStatus } from '@/types/token'
import type { OlderModel } from '@/utils/runtime/models'
import { formatAgo, formatAgoSince, formatHourMinute } from '@/renderer/lib/time'
import type { Freshness } from '@/renderer/app/freshness-model'
import { freshnessTone, sourceFreshness, worstFreshness } from '@/renderer/app/freshness-model'

type QueryLike<T> = Pick<QueryObserverResult<T>, 'status' | 'data'>

interface ConnectionOverviewParams {
  readonly preflight: QueryLike<RuntimePreflight>
  readonly olderModels: readonly OlderModel[]
  readonly gh: QueryLike<GhStatus>
  readonly tokenService: QueryLike<TokenServiceStatus>
  readonly snapshot: BoardSnapshot | undefined
  readonly displayNames: Readonly<Record<string, string>>
  readonly now: Date
}

function checkedAgo(checkedAt: string, now: Date): string {
  return `checked ${formatAgoSince(checkedAt, now)}`
}

function claudeLine(query: QueryLike<RuntimePreflight>, olderModels: readonly OlderModel[], now: Date): ConnectionLine {
  const key = 'claude-code'
  const label = 'Claude Code'
  if (query.status === 'pending') return { key, label, state: 'checking…', age: null, tone: 'idle' }
  if (query.status === 'error' || query.data === undefined) return { key, label, state: "couldn't check", age: null, tone: 'idle' }
  const { diagnosis, checkedAt } = query.data
  const age = checkedAgo(checkedAt, now)
  if (diagnosis === 'unverified' || diagnosis === 'verified') {
    if (olderModels.length > 0) return { key, label, state: 'older model', age, tone: 'attention' }
    return { key, label, state: 'ready', age, tone: 'success' }
  }
  if (diagnosis === 'cli-missing' || diagnosis === 'bundled-fallback') return { key, label, state: 'not installed', age, tone: 'danger' }
  return { key, label, state: 'not ready', age, tone: 'danger' }
}

function ghLine(query: QueryLike<GhStatus>, now: Date): ConnectionLine {
  const key = 'gh'
  const label = 'gh'
  if (query.status === 'pending') return { key, label, state: 'checking…', age: null, tone: 'idle' }
  if (query.status === 'error' || query.data === undefined) return { key, label, state: "couldn't check", age: null, tone: 'idle' }
  const status = query.data
  const age = checkedAgo(status.checkedAt, now)
  switch (status.kind) {
    case 'present':
      return { key, label, state: status.version !== null ? `gh ${status.version}` : 'installed', age, tone: 'success' }
    case 'missing':
      return { key, label, state: 'not installed', age, tone: 'danger' }
    case 'unknown':
      return { key, label, state: "couldn't check", age, tone: 'idle' }
  }
}

function tokenServiceLine(query: QueryLike<TokenServiceStatus>, now: Date): ConnectionLine {
  const key = 'token-service'
  const label = 'Token service'
  if (query.status === 'pending') return { key, label, state: 'checking…', age: null, tone: 'idle' }
  if (query.status === 'error' || query.data === undefined) return { key, label, state: "couldn't check", age: null, tone: 'idle' }
  const { reachable, checkedAt } = query.data
  const age = checkedAgo(checkedAt, now)
  if (reachable) return { key, label, state: 'reachable', age, tone: 'success' }
  return { key, label, state: 'unreachable', age, tone: 'danger' }
}

/** The rate limit of the repository whose GitHub read succeeded last — every repository shares one gh token, so one number is honest. */
function rateLimitLine(snapshot: BoardSnapshot | undefined): ConnectionLine {
  const key = 'github'
  const label = 'GitHub'
  if (snapshot === undefined) return { key, label, state: 'checking…', age: null, tone: 'idle' }
  let newest: { readonly at: number; readonly remaining: number; readonly limit: number; readonly resetAt: string } | null = null
  for (const repository of snapshot.state.repositories) {
    if (!repository.ok) continue
    const read = snapshot.health.find((h) => h.repoId === repository.repoId)?.github.lastSuccessAt ?? null
    const { remaining, limit, resetAt } = repository.rateLimit
    if (read === null || (remaining === 0 && limit === 0)) continue
    const at = Date.parse(read)
    if (newest === null || at > newest.at) newest = { at, remaining, limit, resetAt }
  }
  if (newest === null) return { key, label, state: 'no read yet', age: null, tone: 'idle' }
  const points = `${newest.remaining.toLocaleString('en-US')} points left`
  if (newest.remaining < RATE_LIMIT_FLOOR) return { key, label, state: `${points} · resets ${formatHourMinute(newest.resetAt)}`, age: null, tone: 'attention' }
  return { key, label, state: points, age: null, tone: 'success' }
}

const SOURCE_LABELS: Readonly<Record<'sessions' | 'worktrees' | 'denials', string>> = { sessions: 'Sessions', worktrees: 'Worktrees', denials: 'Denials' }

/** `GitHub read 3m ago · late` — `prefix` is the source's name where the line's label does not already carry it. */
function freshnessState(freshness: Freshness, prefix: string): string {
  const lead = prefix === '' ? '' : `${prefix} `
  const read = (ageMs: number | null): string => (ageMs === null ? `${lead}never read` : `${lead}read ${formatAgo(ageMs)}`)
  switch (freshness.kind) {
    case 'never-read':
      return `${lead}not read yet`
    case 'fresh':
      return read(freshness.ageMs)
    case 'late':
      return `${read(freshness.ageMs)} · late`
    case 'stale':
      return `${read(freshness.ageMs)} · not updating`
    case 'failing':
      return `${read(freshness.ageMs)} · failing`
    case 'deferred':
      return `${read(freshness.ageMs)} · rate-limited until ${formatHourMinute(freshness.until)}`
  }
}

function repositoryLines(snapshot: BoardSnapshot | undefined, displayNames: Readonly<Record<string, string>>, now: Date): readonly ConnectionLine[] {
  if (snapshot === undefined) return []
  return snapshot.health.map((health) => {
    const freshness = sourceFreshness(health.github, snapshot.policy.baseIntervalMs.github, now)
    return { key: `repo:${health.repoId}`, label: displayNames[health.repoId] ?? health.repoId, state: freshnessState(freshness, 'GitHub'), age: null, tone: freshnessTone(freshness) }
  })
}

/** One line per machine-local source, each at the worst level across every repository's health. */
function sourceLines(snapshot: BoardSnapshot | undefined, now: Date): readonly ConnectionLine[] {
  if (snapshot === undefined) return []
  const lines: ConnectionLine[] = []
  for (const kind of ['sessions', 'worktrees', 'denials'] as const) {
    const worst = worstFreshness(snapshot.health.map((health) => sourceFreshness(health[kind], snapshot.policy.baseIntervalMs[kind], now)))
    if (worst === null) continue
    lines.push({ key: `source:${kind}`, label: SOURCE_LABELS[kind], state: freshnessState(worst, ''), age: null, tone: freshnessTone(worst) })
  }
  return lines
}

export function connectionOverview(params: ConnectionOverviewParams): readonly ConnectionLine[] {
  const { preflight, olderModels, gh, tokenService, snapshot, displayNames, now } = params
  return [claudeLine(preflight, olderModels, now), ghLine(gh, now), tokenServiceLine(tokenService, now), rateLimitLine(snapshot), ...repositoryLines(snapshot, displayNames, now), ...sourceLines(snapshot, now)]
}

/** `Claude Code · ready · checked 2m ago` — the popover's and the tab's one line shape. */
export function connectionText(line: ConnectionLine): string {
  return [line.label, line.state, line.age].filter((part): part is string => part !== null).join(' · ')
}
