// Pure: the file-contention gate over each plan's files block.

export interface ClaimedItem {
  readonly item: number
  readonly paths: readonly string[]
}

export interface OccupiedEntry {
  readonly item: number
  readonly label: string
  readonly paths: readonly string[]
  /** The ticket this item is stacked on, the link down its chain. */
  readonly stackedOn: number | null
  /** Has an open pull request and isn't escalated, so a candidate can stack on it. */
  readonly stackable: boolean
  /** Has an open pull request, escalated or not, so an epic sibling can stack on it. */
  readonly openPullRequest: boolean
}

export interface GateHeld {
  readonly item: number
  readonly blocker: number
  readonly blockers: readonly number[]
  readonly blockerLabel: string
  readonly depth: number
  readonly contendedPaths: readonly string[]
  /** The ticket this held candidate could stack on; `null` when stacking is off or no chain top applies. */
  readonly recommend: number | null
}

export interface GateStacked {
  readonly item: number
  readonly base: number
}

export interface GateResult {
  readonly dispatch: readonly number[]
  readonly stacked: readonly GateStacked[]
  readonly held: readonly GateHeld[]
}

type GateOutcome =
  | { readonly kind: 'dispatch' }
  | { readonly kind: 'hold'; readonly held: Omit<GateHeld, 'item'> }

/** One claimed path per non-blank line, the first token. `null` when the plan has no files fence: the caller dispatches it unchecked. */
export function parseFilesBlock(planBody: string | null | undefined): readonly string[] | null {
  const m = /```files\n([\s\S]*?)```/.exec(planBody ?? '')
  if (!m) return null
  const paths: string[] = []
  for (const line of (m[1] ?? '').split('\n')) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    const path = trimmed.split(/\s+/)[0]
    if (path) paths.push(path)
  }
  return paths
}

/** A trailing `/` on either side matches any path beneath it. */
function claimsOverlap(a: string, b: string): boolean {
  const aDir = a.endsWith('/')
  const bDir = b.endsWith('/')
  if (aDir && bDir) return a === b || a.startsWith(b) || b.startsWith(a)
  if (aDir) return b === a.slice(0, -1) || b.startsWith(a)
  if (bDir) return a === b.slice(0, -1) || a.startsWith(b)
  return a === b
}

/** Shared files are still claimed, never contended. */
export function excludeShared(paths: readonly string[], sharedFiles: readonly string[]): readonly string[] {
  return paths.filter((p) => !sharedFiles.some((s) => claimsOverlap(p, s)))
}

/** Count of `candidatePaths` that overlap at least one of `otherPaths`. */
export function overlapDepth(candidatePaths: readonly string[], otherPaths: readonly string[]): number {
  return candidatePaths.filter((cp) => otherPaths.some((op) => claimsOverlap(cp, op))).length
}

/** Every in-flight item whose non-shared claims overlap at or above `threshold`, in occupied-set order, never pooled across items. */
function blockersOf(
  nonShared: readonly string[],
  occupiedSet: readonly OccupiedEntry[],
  sharedFiles: readonly string[],
  threshold: number,
): readonly OccupiedEntry[] {
  return occupiedSet.filter((occ) => overlapDepth(nonShared, excludeShared(occ.paths, sharedFiles)) >= threshold)
}

/** The items on `entry`'s chain, itself first, following `stackedOn` down through the occupied set. */
function chainOf(entry: OccupiedEntry, occupiedSet: readonly OccupiedEntry[]): ReadonlySet<number> {
  const visited = new Set<number>()
  let current: OccupiedEntry | undefined = entry
  while (current && !visited.has(current.item)) {
    visited.add(current.item)
    const next: number | null = current.stackedOn
    current = next === null ? undefined : occupiedSet.find((o) => o.item === next)
  }
  return visited
}

/** The blocker whose chain passes through every other blocker, or `null` when they sit on separate chains. */
function chainTop(blockers: readonly OccupiedEntry[], occupiedSet: readonly OccupiedEntry[]): OccupiedEntry | null {
  return (
    blockers.find((top) => {
      const chain = chainOf(top, occupiedSet)
      return blockers.every((b) => chain.has(b.item))
    }) ?? null
  )
}

function heldBy(
  nonShared: readonly string[],
  listed: readonly OccupiedEntry[],
  primary: OccupiedEntry,
  sharedFiles: readonly string[],
  recommend: number | null = null,
): GateOutcome {
  const listedPaths = listed.map((b) => excludeShared(b.paths, sharedFiles))
  const contendedPaths = nonShared.filter((cp) => listedPaths.some((paths) => paths.some((op) => claimsOverlap(cp, op))))
  return {
    kind: 'hold',
    held: {
      blocker: primary.item,
      blockers: listed.map((b) => b.item),
      blockerLabel: primary.label,
      depth: contendedPaths.length,
      contendedPaths,
      recommend,
    },
  }
}

/** Hold on the epic base when one is decided and nothing in the occupied set already stacked on it (recommending the base), else dispatch, or hold on the top of the one chain the candidate contends with (recommending the top when stacking is on). */
function gateCandidate(
  item: number,
  candidatePaths: readonly string[],
  occupiedSet: readonly OccupiedEntry[],
  sharedFiles: readonly string[],
  threshold: number,
  stacking: boolean,
  epicStacks: ReadonlyMap<number, number>,
): GateOutcome {
  const epicBase = epicStacks.get(item)
  if (epicBase !== undefined && !occupiedSet.some((o) => o.stackedOn === epicBase)) {
    const baseEntry = occupiedSet.find((o) => o.item === epicBase)
    return {
      kind: 'hold',
      held: { blocker: epicBase, blockers: [epicBase], blockerLabel: baseEntry?.label ?? '', depth: 0, contendedPaths: [], recommend: epicBase },
    }
  }
  const nonShared = excludeShared(candidatePaths, sharedFiles)
  const blockers = blockersOf(nonShared, occupiedSet, sharedFiles, threshold)
  const first = blockers[0]
  if (!first) return { kind: 'dispatch' }
  if (!stacking) return heldBy(nonShared, [first], first, sharedFiles)
  const top = chainTop(blockers, occupiedSet)
  if (!top) return heldBy(nonShared, blockers, first, sharedFiles)
  if (!top.stackable) return heldBy(nonShared, blockers, top, sharedFiles)
  if (occupiedSet.some((o) => o.stackedOn === top.item)) return heldBy(nonShared, blockers, top, sharedFiles)
  return heldBy(nonShared, blockers, top, sharedFiles, top.item)
}

/** Approved stacks are decided first, then survivors sort ascending by overlap count and dispatch in that order, growing the occupied set as each stacks or dispatches. */
export function gateCandidates(
  candidates: readonly ClaimedItem[],
  occupiedSet: readonly OccupiedEntry[],
  sharedFiles: readonly string[],
  threshold: number,
  stacking: boolean,
  epicStacks: ReadonlyMap<number, number>,
  approves: (item: number, base: number) => boolean = () => false,
): GateResult {
  let growing = occupiedSet
  const occupy = (c: ClaimedItem, stackedOn: number | null): void => {
    growing = [...growing, { item: c.item, label: 'dispatching', paths: c.paths, stackedOn, stackable: false, openPullRequest: false }]
  }

  const stacked: GateStacked[] = []
  const waiting: ClaimedItem[] = []
  for (const c of candidates) {
    const outcome = gateCandidate(c.item, c.paths, growing, sharedFiles, threshold, stacking, epicStacks)
    const base = outcome.kind === 'hold' ? outcome.held.recommend : null
    if (base !== null && approves(c.item, base)) {
      stacked.push({ item: c.item, base })
      occupy(c, base)
    } else waiting.push(c)
  }

  const held: GateHeld[] = []
  const survivors: ClaimedItem[] = []
  for (const c of waiting) {
    const outcome = gateCandidate(c.item, c.paths, growing, sharedFiles, threshold, stacking, epicStacks)
    if (outcome.kind === 'hold') held.push({ item: c.item, ...outcome.held })
    else survivors.push(c)
  }

  const conflictCount = (c: ClaimedItem): number =>
    survivors
      .filter((other) => other.item !== c.item)
      .filter((other) => {
        const a = excludeShared(c.paths, sharedFiles)
        const b = excludeShared(other.paths, sharedFiles)
        return overlapDepth(a, b) >= threshold
      }).length

  const ordered = [...survivors].sort((a, b) => conflictCount(a) - conflictCount(b))

  const dispatch: number[] = []
  for (const c of ordered) {
    const outcome = gateCandidate(c.item, c.paths, growing, sharedFiles, threshold, stacking, epicStacks)
    if (outcome.kind === 'hold') {
      held.push({ item: c.item, ...outcome.held })
      continue
    }
    dispatch.push(c.item)
    occupy(c, null)
  }

  return { dispatch, stacked, held }
}
