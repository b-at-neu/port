// One app run for a scenario: real dispatcher, real pipeline writers, a fake GitHub and a scripted hosted store. A restart is a second call over the same disk.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { vi } from 'vitest'
import type { AppContext } from '@/main/app/context'
import { createDispatcher } from '@/main/dispatch/dispatcher'
import { pathOps } from '@/main/platform/paths'
import { FILE_VERSION } from '@/main/pipeline/state/model'
import { createRefreshMemo, createUnknownStreaks } from '@/main/pipeline/tick/ledger'
import { planTick } from '@/main/pipeline/tick/plan'
import type { BoardSnapshot } from '@/types/board'
import type { RunState } from '@/types/dispatch'
import type { LinearSetupGate } from '@/types/linear'
import type { PlatformFs } from '@/types/platform'
import type { TrackerVendor } from '@/utils/tickets/key'
import type { SessionKey } from '@/types/hosting'
import type { StageOutcome } from '@/types/stage-session'
import type { ReconciledItem } from '@/types/state'
import type { TickReport } from '@/types/tick'
import type { StagePlanFile, Ticket } from '@/utils/pipeline/ticket'
import type { RepoCompatibility, RepoId, ResolvedRepoConfig } from '@/utils/repos'
import { boardSnapshot, reconciledItem, repositoryState } from './board-snapshot'
import { createTestContext, freshMemos } from './context'
import { createFakeFs } from './fake-platform'
import { createFakeGitHub, type FakeItem } from './fake-github'
import { readyEntry } from './repo-config'
import { scriptedStage } from './stage'
import { ticketAt } from './tickets'

export const SCENARIO_REPO = 'repo-a' as RepoId
// The audit log and the body files go through the host filesystem, so this directory is real; everything else lives in the fake one.
const SCRATCH = mkdtempSync(join(tmpdir(), 'port-scenario-'))
const STATE_FILE = `${SCRATCH}/pipeline-state.json`
const AT = '2026-01-01T00:00:00.000Z'

export interface ScenarioOptions {
  readonly fs?: PlatformFs
  readonly items?: readonly FakeItem[]
  /** Who the repository's ownership record names: the app, another session, or nobody. */
  readonly owner?: 'app' | 'terminal' | 'none'
  readonly runState?: RunState
  /** `linear` makes the repository a Linear one, keyed `ENG`. */
  readonly tracker?: TrackerVendor
  readonly linearSetup?: LinearSetupGate
  /** The repository's config-version state; absent means up to date. */
  readonly compatibility?: RepoCompatibility
  /** The operator's login resolves, as the controls that record who acted need. */
  readonly signedIn?: boolean
  /** Overrides on the repository's resolved config. */
  readonly config?: Partial<ResolvedRepoConfig>
}

/** The disk an earlier app run left behind: these tickets seeded in the pipeline state file. */
export async function diskWith(...tickets: readonly Ticket[]): Promise<PlatformFs> {
  const fs = createFakeFs()
  await fs.writeJsonAtomic(STATE_FILE, { version: FILE_VERSION, dispatch: {}, repositories: { [SCENARIO_REPO]: { seededAt: AT, tickets: Object.fromEntries(tickets.map((ticket) => [String(ticket.ticket), ticket])) } } })
  return fs
}

type Actionable = TickReport['actionable'][number]

const STAGE_OF_AGENT: Record<Actionable['agent'], Actionable['stage']> = { plan: 'plan', impl: 'implement', review: 'review', revise: 'revise' }

const MODE_OF_AGENT: Record<Actionable['agent'], Actionable['mode']> = { plan: 'fresh', impl: 'implement', review: 'review', revise: 'revise' }

export const actionable =(number: number, agent: Actionable['agent'], kind: Actionable['kind'] = 'issue', stackedOn: number | null = null): Actionable => ({ number, kind, stage: STAGE_OF_AGENT[agent], mode: MODE_OF_AGENT[agent], agent, unchecked: false, stackedOn, cycle: null })

export const tickReport = (overrides: Partial<TickReport> = {}): TickReport => ({ repoId: SCENARIO_REPO, displayName: 'o/a', blind: null, actionable: [], held: [], claims: [], nextTickAt: null, observations: [], autoApprovals: [], labelRepairs: [], ...overrides })

export const snapshotWith = (...tick: TickReport[]): BoardSnapshot => boardSnapshot([repositoryState([])], undefined, { tick })

export async function scenarioRig(options: ScenarioOptions = {}) {
  const fs = options.fs ?? createFakeFs()
  const github = createFakeGitHub({ viewer: 'viewer', items: options.items ?? [] })
  let board = boardSnapshot()
  const watcher = { republish: vi.fn(), refresh: vi.fn(() => Promise.resolve({} as BoardSnapshot)), snapshot: () => board }
  const live: { -readonly [K in keyof AppContext['live']]?: AppContext['live'][K] } = { memos: freshMemos(), watcher: watcher as unknown as AppContext['live']['watcher'] }
  const versioned = options.compatibility === undefined ? {} : { compatibility: options.compatibility }
  const entry = options.tracker === 'linear' ? readyEntry(versioned, { tracker: 'linear', ticketPrefix: 'ENG', ...options.config }) : readyEntry(versioned, options.config)
  const ctx = createTestContext({ platform: { ...github.platform, fs, paths: { userData: SCRATCH, temp: SCRATCH, logs: SCRATCH } }, repositories: [entry], live, linearSetup: options.linearSetup, ...(options.signedIn === true ? { operatorLogin: () => Promise.resolve({ ok: true as const, login: 'viewer' }) } : {}) })
  await ctx.ready
  const ownershipFile = pathOps.join(entry.path, '.port', 'cockpit.json')
  const owner = options.owner ?? 'app'
  if (owner !== 'none') await ctx.fs.writeText(ownershipFile, JSON.stringify({ repo: entry.config.repo, owner: owner === 'app' ? 'app' : 'terminal', since: AT }))
  await ctx.stores.runStates.set([SCENARIO_REPO], options.runState ?? 'dispatching', ctx.clock.now().toISOString())
  const stage = scriptedStage(ctx.stores.runs, SCENARIO_REPO, ctx.clock.now)
  live.hostedStore = stage.store
  live.stageLauncher = stage.launcher as unknown as AppContext['live']['stageLauncher']
  const dispatcher = createDispatcher(ctx)
  live.dispatcher = dispatcher

  /** What the tick makes of the claimed item, given the dispatcher's liveness and the runs on disk. */
  const tickOver = (item: ReconciledItem, readAt: string): TickReport =>
    planTick({
      repository: repositoryState([item], {}, readAt),
      runsOf: (repoId, kind, number) => ctx.stores.runs.runsOf(repoId, kind, number),
      stageLiveness: dispatcher.stageLiveness(SCENARIO_REPO),
      unknownStreaks: createUnknownStreaks(),
      nextDecisionAt: new Date(readAt),
      now: () => new Date(readAt),
      reviewCycleCap: 5,
      startedTasks: [],
      refreshMemo: createRefreshMemo(),
      checkDispositions: {},
      holdSessionRequired: false,
    })

  return {
    ctx,
    github,
    stage,
    dispatcher,
    runs: ctx.stores.runs,
    ticket: (number: number) => ctx.stores.pipelineState.ticket(SCENARIO_REPO, { kind: 'issue', number }),
    consider: (...tick: TickReport[]) => dispatcher.consider(snapshotWith(...tick)),
    /** The session ends with a hand-back: the run records its outcome and the dispatcher settles the stage. */
    finish: async (key: SessionKey, outcome: StageOutcome, plan: StagePlanFile | null = null) => {
      await stage.handBack(key, outcome)
      dispatcher.recordOutcome(SCENARIO_REPO, `run-${key.slice('hosted-'.length)}`, outcome, plan)
    },
    tickOver,
    /** The `owner` the repository's ownership record holds now, `null` when there is none. */
    ownerOnDisk: async (): Promise<string | null> => {
      const read = await ctx.fs.readJson<{ readonly owner: string }>(ownershipFile)
      return read.ok ? read.value.owner : null
    },
    /** What the watcher's snapshot reads from now on: the board the operator's controls act on. */
    showBoard: (...items: readonly ReconciledItem[]) => {
      board = boardSnapshot([repositoryState(items)])
    },
    claimedItem: (number: number) => reconciledItem({ number, kind: 'issue', ticket: ticketAt('implement', { kind: 'running', runId: null }, { repo: 'o/a' as Ticket['repo'], ticket: number }) }),
  }
}
