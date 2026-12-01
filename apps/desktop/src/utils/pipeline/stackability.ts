// Pure: whether a ticket can stack on the top of its epic-sibling blocker chain, applied to a batch at once.

export interface StackTicket {
  readonly item: number
  /** `null`: no parent epic. `'unread'`: the parent read failed. */
  readonly epic: number | null | 'unread'
  /** `'unread'`: the blocker read errored or was truncated. */
  readonly openBlockers: readonly number[] | 'unread'
}

export interface StackOccupant {
  readonly item: number
  readonly stackedOn: number | null
  readonly openPullRequest: boolean
}

export type NotStackableReason = 'no-blockers' | 'no-epic' | 'unread' | 'other-epic' | 'not-a-chain' | 'base-no-pull-request' | 'base-taken'

export type Stackability = { readonly kind: 'stack'; readonly on: number } | { readonly kind: 'not-stackable'; readonly reason: NotStackableReason }

type Verdict = { readonly base: number } | { readonly reason: NotStackableReason }

const notStackable = (reason: NotStackableReason): Verdict => ({ reason })

/** Every ticket reachable from `from` over open-blocker edges, restricted to `within`. `'unread'` when an edge list was not read. */
function reachableFrom(from: number, within: ReadonlySet<number>, known: ReadonlyMap<number, StackTicket>): ReadonlySet<number> | 'unread' {
  const seen = new Set<number>()
  const queue = [from]
  for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
    const edges = known.get(next)?.openBlockers
    if (edges === undefined || edges === 'unread') return 'unread'
    for (const blocker of edges) {
      if (!within.has(blocker) || seen.has(blocker)) continue
      seen.add(blocker)
      queue.push(blocker)
    }
  }
  return seen
}

/** The one blocker that reaches every other, or a reason. Parallel blockers and cycles are not a chain. */
function chainBase(blockers: readonly number[], known: ReadonlyMap<number, StackTicket>): Verdict {
  const within = new Set(blockers)
  const reach = new Map<number, ReadonlySet<number>>()
  for (const blocker of blockers) {
    const reached = reachableFrom(blocker, within, known)
    if (reached === 'unread') return notStackable('unread')
    if (reached.has(blocker)) return notStackable('not-a-chain')
    reach.set(blocker, reached)
  }
  const base = blockers.find((b) => (reach.get(b)?.size ?? 0) === blockers.length - 1)
  if (base === undefined) return notStackable('not-a-chain')
  const ordered = blockers.every((a) => blockers.every((b) => a === b || reach.get(a)?.has(b) === true || reach.get(b)?.has(a) === true))
  return ordered ? { base } : notStackable('not-a-chain')
}

/** Steps 1–3: the candidate's own shape, its blockers' epics, and the chain. */
function baseOf(candidate: StackTicket, known: ReadonlyMap<number, StackTicket>): Verdict {
  const { openBlockers, epic } = candidate
  if (openBlockers === 'unread') return notStackable('unread')
  if (openBlockers.length === 0) return notStackable('no-blockers')
  if (epic === 'unread') return notStackable('unread')
  if (epic === null) return notStackable('no-epic')
  const blockers = [...new Set(openBlockers)]
  let otherEpic = false
  for (const number of blockers) {
    const blocker = known.get(number)
    if (blocker === undefined || blocker.epic === 'unread') return notStackable('unread')
    if (blocker.epic !== epic) otherEpic = true
  }
  if (otherEpic) return notStackable('other-epic')
  return chainBase(blockers, known)
}

/** Which candidates stack on their epic chain's top, and why the rest do not. The lowest ticket number wins a base two candidates share. */
export function stackabilitiesOf(candidates: readonly StackTicket[], known: ReadonlyMap<number, StackTicket>, occupants: readonly StackOccupant[]): ReadonlyMap<number, Stackability> {
  const result = new Map<number, Stackability>()
  const eligible = new Map<number, number[]>()
  for (const candidate of candidates) {
    const verdict = baseOf(candidate, known)
    if ('reason' in verdict) {
      result.set(candidate.item, { kind: 'not-stackable', reason: verdict.reason })
      continue
    }
    const { base } = verdict
    if (!occupants.some((o) => o.item === base && o.openPullRequest)) {
      result.set(candidate.item, { kind: 'not-stackable', reason: 'base-no-pull-request' })
      continue
    }
    if (occupants.some((o) => o.item !== candidate.item && o.stackedOn === base)) {
      result.set(candidate.item, { kind: 'not-stackable', reason: 'base-taken' })
      continue
    }
    eligible.set(base, [...(eligible.get(base) ?? []), candidate.item])
  }
  for (const [base, items] of eligible) {
    const winner = Math.min(...items)
    for (const item of items) {
      result.set(item, item === winner ? { kind: 'stack', on: base } : { kind: 'not-stackable', reason: 'base-taken' })
    }
  }
  return result
}
