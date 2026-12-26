// An in-memory AppContext, and the call that runs an action exactly as the router does.
import type { AppContext } from '@/main/app/context'
import type { PipelineMemos } from '@/main/pipeline/context'
import { actions } from '@/main/app/router'
import { runAction } from '@/main/app/run-action'
import { createRunStateStore } from '@/main/pipeline/state/run-state'
import { createRunStore } from '@/main/pipeline/state/run-store'
import { createDenialLedger } from '@/main/pipeline/denials/store'
import { createStackApprovals } from '@/main/pipeline/stack-approvals/store'
import { createModelReadings } from '@/main/sessions/runtime/model-readings'
import { createIncidentLog } from '@/main/pipeline/incidents/log'
import { FILE_VERSION } from '@/main/pipeline/state/model'
import { createPipelineStateStore, PIPELINE_STATE_FILE } from '@/main/pipeline/state/store'
import { createForceDispatch, createRefreshMemo, createRerunMemo, createStackLinkMemo, createUnknownStreaks } from '@/main/pipeline/tick/ledger'
import { createRecentsStore } from '@/main/features/folders/recents'
import { createScopeSnapshots } from '@/main/features/flow/scope/snapshot-store'
import { createSessionIndex } from '@/main/sessions/hosting/session-index'
import { createUsageLedger } from '@/main/sessions/hosting/usage-ledger'
import { vi, type Mock } from 'vitest'
import { createGithubTracker } from '@/main/github/tracker'
import type { Tracker } from '@/types/tracker'
import { createLinearSetupGate } from '@/main/linear/setup-gate'
import type { Platform } from '@/main/platform'
import type { LinearSetupGate } from '@/types/linear'
import { pathOps } from '@/main/platform/paths'
import { isReadyEntry, readyOf, type Repos } from '@/main/repos'
import type { BoardSnapshot } from '@/types/board'
import type { RunState, StageLaunchRequest, StageLaunchResult } from '@/types/dispatch'
import type { HostedStore } from '@/types/hosting'
import { DISPATCH_STORE_DEFAULTS, storeStub } from '../fixtures/store'
import { boardSnapshot } from './board-snapshot'
import { createFakeGitHub, type FakeGitHub, type FakeItem } from './fake-github'
import { readyEntry } from './repo-config'
import { runOf } from './tickets'
import type { EventMap, EventName } from '@/main/app/events'
import type { StateEngine } from '@/main/pipeline/context'
import type { ActionInput, ActionName, ActionOutput } from '@/types/ipc'
import type { Ticket } from '@/utils/pipeline/ticket'
import type { RepoId, RepositoryEntry } from '@/utils/repos'
import { createFakePlatform, type FakePlatform } from './fake-platform'
import { createFunnel } from '@/main/features/telemetry/funnel'
import { NO_TOOL_VERSIONS } from '@/utils/telemetry/versions'
import { recordingTelemetry } from './telemetry'
import type { ErrorReporter, Telemetry } from '@/types/telemetry'
import { createErrorReporter } from '@/main/features/telemetry/errors'
import { createIdentityService } from '@/main/github/identity/service'
import { createViewerReader } from '@/main/github/viewer'
import type { IdentityService } from '@/types/identity'
import type { TokenProvider } from '@/types/token'
import type { ViewerLoginRead } from '@/types/tracker'

const SEEDED_AT = '2026-11-23T12:00:00.000Z'

export interface TestContextOptions {
  readonly platform?: Partial<Platform>
  readonly repositories?: readonly RepositoryEntry[]
  /** Seeds the pipeline state file with these tickets for one repository, so it reads as seeded. */
  readonly tickets?: { readonly repoId: RepoId; readonly tickets: readonly Ticket[] }
  readonly repos?: Partial<Repos>
  /** Defaults to the real tracker over `platform`'s fake transports. */
  readonly tracker?: Tracker
  /** Defaults to the real gate over `platform`'s fake Linear transport. */
  readonly linearSetup?: LinearSetupGate
  /** Defaults to a recording fake over the real service. */
  readonly telemetry?: Telemetry
  readonly errorReports?: ErrorReporter
  readonly identity?: IdentityService
  readonly operatorLogin?: () => Promise<ViewerLoginRead>
  readonly stores?: Partial<AppContext['stores']>
  readonly live?: Partial<AppContext['live']>
}

export type TestContext = AppContext & {
  /** Settles once the pipeline state file has been read and its boot recovery written. */
  readonly ready: Promise<void>
  readonly clock: FakePlatform['clock']
  readonly emitted: { readonly event: EventName; readonly payload: unknown }[]
}

/** A member the test did not pass throws on read, so no action silently runs against a stand-in. */
function unscriptedGroup<T extends object>(group: string, given: Partial<T>): T {
  return new Proxy(given, {
    get(target, key, receiver) {
      if (key in target) return Reflect.get(target, key, receiver) as unknown
      if (typeof key === 'symbol' || key === 'then') return undefined
      throw new Error(`ctx.${group}.${key} is not in this test context; pass it to createTestContext`)
    },
  }) as T
}

/** An engine whose unscripted members throw. */
export function fakeEngine(given: Partial<StateEngine>): StateEngine {
  return unscriptedGroup('live.engine', given)
}

function memoryRepos(seed: readonly RepositoryEntry[], platform: Platform): Repos {
  let entries = [...seed]
  const repos: Repos = {
    list: () => Promise.resolve({ ok: true as const, repositories: entries }),
    resolve: (repoId) => Promise.resolve(readyOf({ ok: true, repositories: entries }, repoId)),
    remove: (id) => {
      const remaining = entries.filter((entry) => entry.id !== id)
      if (remaining.length === entries.length) return Promise.resolve({ ok: false as const, kind: 'not-registered' as const, message: `no repository is registered with id '${id}'` })
      entries = remaining
      return Promise.resolve({ ok: true as const, repositories: entries })
    },
    add: async () => {
      const picked = await platform.dialogs.chooseDirectory()
      if (picked === null) return { ok: true as const, outcome: 'cancelled' as const }
      throw new Error('repos.add picked a directory; pass repos.add to createTestContext')
    },
  }
  return repos
}

export function createTestContext(options: TestContextOptions = {}): TestContext {
  const fake = createFakePlatform()
  const platform: FakePlatform = { ...fake, ...options.platform, clock: (options.platform?.clock as FakePlatform['clock'] | undefined) ?? fake.clock }
  const emitted: TestContext['emitted'] = []

  const repos: Repos = { ...memoryRepos(options.repositories ?? [], platform), ...options.repos }

  const path = (file: string): string => `${platform.paths.userData}/${file}`
  if (options.tickets !== undefined) {
    const { repoId, tickets } = options.tickets
    void platform.fs.writeJsonAtomic(path(PIPELINE_STATE_FILE), { version: FILE_VERSION, dispatch: {}, repositories: { [repoId]: { seededAt: SEEDED_AT, tickets: Object.fromEntries(tickets.map((ticket) => [String(ticket.ticket), ticket])) } } })
  }
  const telemetry = options.telemetry ?? recordingTelemetry()
  const identity = options.identity ?? createIdentityService({ githubAuth: platform.githubAuth, secrets: platform.secrets, clock: platform.clock })
  const operatorLogin = options.operatorLogin ?? createViewerReader(identity)
  const state = createPipelineStateStore({ ...platform, telemetry })
  const stores = {
    runs: createRunStore({ store: state, newId: () => globalThis.crypto.randomUUID(), now: platform.clock.now }),
    runStates: createRunStateStore(state, path(PIPELINE_STATE_FILE)),
    pipelineState: state,
    denialLedger: createDenialLedger(platform),
    incidentLog: createIncidentLog(platform),
    sessionIndex: createSessionIndex({ path: path('session-index.json'), readJson: platform.fs.readJson, writeJsonAtomic: platform.fs.writeJsonAtomic, now: platform.clock.now }),
    scopeSnapshots: createScopeSnapshots(platform),
    usageLedger: createUsageLedger({ path: path('usage-ledger.json'), readJson: platform.fs.readJson, writeJsonAtomic: platform.fs.writeJsonAtomic, now: platform.clock.now, bootId: 'test-boot' }),
    recents: createRecentsStore(platform, { dir: platform.paths.userData }),
    modelReadings: createModelReadings(platform),
    ...options.stores,
  }

  const tokenCache: TokenProvider = { get: () => Promise.resolve({ ok: false, kind: 'signed-out' as const, message: 'test context has no token cache' }) }

  return {
    ...platform,
    identity,
    tokenCache,
    operatorLogin,
    stagePrompts: '/test/stage-prompts',
    artifactsScript: '/test/bin/artifacts.mjs',
    emit: <E extends EventName>(event: E, payload: EventMap[E]) => {
      emitted.push({ event, payload })
    },
    emitted,
    ready: state.ready,
    repos,
    tracker: options.tracker ?? createGithubTracker({ ...platform, operatorLogin }),
    linearSetup: options.linearSetup ?? createLinearSetupGate(platform),
    telemetry,
    errorReports: options.errorReports ?? createErrorReporter({ telemetry, clock: platform.clock }),
    funnel: createFunnel(telemetry, Promise.resolve(NO_TOOL_VERSIONS)),
    stores: unscriptedGroup('stores', stores),
    live: unscriptedGroup('live', options.live ?? {}),
  }
}

type IdleDispatcher = Pick<AppContext['live']['dispatcher'], 'status' | 'liveStages' | 'holdsSessionRequired' | 'stageLiveness' | 'endedStages'>

const IDLE_DISPATCHER: IdleDispatcher = {
  status: () => [],
  liveStages: () => [],
  holdsSessionRequired: () => true,
  stageLiveness: () => null,
  endedStages: () => [],
}

const EMPTY_PROJECTION = { repositories: [], sessions: { ok: true, sessions: [], agents: [], unattributed: 0, unresolved: [], unreadable: [], scannedProjects: 0, scanMs: 0, scannedAt: '2026-01-01T00:00:00.000Z' }, readAt: '2026-01-01T00:00:00.000Z' } as const

const OK_REFRESH = { ok: true, at: '2026-01-01T00:00:00.000Z' } as const

/** A scripted engine: every refresh succeeds and the board projects empty, each member replaceable. */
export function scriptedEngine(overrides: Partial<StateEngine> = {}): StateEngine {
  const unscripted = (name: string) => () => Promise.reject(new Error(`engine.${name} is not scripted`))
  return {
    refreshSessions: () => Promise.resolve(OK_REFRESH),
    refreshWorktrees: () => Promise.resolve(OK_REFRESH),
    refreshDenials: () => Promise.resolve(OK_REFRESH),
    refreshGithub: () => Promise.resolve(OK_REFRESH),
    recordGithubFailure: () => Promise.resolve(),
    recordItemStates: () => Promise.resolve(),
    precheckGithub: () => Promise.resolve({ ok: true, changed: false, at: OK_REFRESH.at }),
    project: () => Promise.resolve(EMPTY_PROJECTION),
    scanSessions: unscripted('scanSessions'),
    listSessions: unscripted('listSessions'),
    search: unscripted('search'),
    tailOpen: unscripted('tailOpen'),
    tailPoll: unscripted('tailPoll'),
    tailClose: unscripted('tailClose'),
    forgetRepo: unscripted('forgetRepo'),
    ...overrides,
  }
}

export interface WatcherContextOptions extends TestContextOptions {
  readonly engine?: Partial<StateEngine>
  readonly dispatcher?: Partial<IdleDispatcher>
}

export function freshMemos(): PipelineMemos {
  return { unknownStreaks: createUnknownStreaks(), refreshMemo: createRefreshMemo(), rerunMemo: createRerunMemo(), stackLinkMemo: createStackLinkMemo(), forceDispatch: createForceDispatch(), stackApprovals: createStackApprovals(createFakePlatform()) }
}

/** A test context whose `live` holds what the watcher reads: a scripted engine, an idle dispatcher, fresh memos. */
export function watcherContext(options: WatcherContextOptions = {}): TestContext {
  const { engine, dispatcher, ...rest } = options
  return createTestContext({
    ...rest,
    live: {
      engine: scriptedEngine(engine),
      dispatcher: { ...IDLE_DISPATCHER, ...dispatcher } as unknown as AppContext['live']['dispatcher'],
      autoPlanner: { refused: () => new Set<number>() } as unknown as AppContext['live']['autoPlanner'],
      memos: freshMemos(),
      ...rest.live,
    },
  })
}

export interface DispatchContextOptions {
  readonly owner?: 'none' | 'app' | 'unreadable'
  readonly runState?: RunState
  /** What the fake GitHub holds, for every read and write the dispatch passes make. */
  readonly items?: readonly FakeItem[]
  readonly tickets?: TestContextOptions['tickets']
  readonly repositories?: readonly RepositoryEntry[]
  /** A launch that succeeds is recorded as the run a real launcher would start. */
  readonly launcher?: (request: StageLaunchRequest) => Promise<StageLaunchResult>
  readonly store?: Partial<HostedStore>
  readonly live?: Partial<AppContext['live']>
}

export type DispatchTestContext = TestContext & {
  readonly github: FakeGitHub
  readonly watcher: { readonly republish: Mock; readonly refresh: Mock }
  /** Assigns what `live` holds once a service exists, the way the composition root does. */
  readonly wire: Partial<Record<keyof AppContext['live'], unknown>>
}

/** A test context for the dispatch passes: fake GitHub, the repository's owner on disk, a run state, and a scripted store and launcher. */
export async function dispatchContext(options: DispatchContextOptions = {}): Promise<DispatchTestContext> {
  const repositories = options.repositories ?? [readyEntry()]
  const entry = repositories[0]
  const github = createFakeGitHub({ viewer: 'viewer', items: options.items ?? [] })
  const watcher = { republish: vi.fn(), refresh: vi.fn(() => Promise.resolve({} as BoardSnapshot)), snapshot: () => boardSnapshot() }
  const live: Partial<AppContext['live']> = {
    hostedStore: storeStub({ ...DISPATCH_STORE_DEFAULTS, ...options.store }),
    watcher: watcher as unknown as AppContext['live']['watcher'],
    memos: freshMemos(),
    ...options.live,
  }
  const ctx = createTestContext({ platform: github.platform, repositories, tickets: options.tickets, live })
  if (live.stageLauncher === undefined && options.launcher !== undefined) {
    const launch = options.launcher
    const repoId = entry?.id ?? ('repo-a' as RepoId)
    ;(live as { stageLauncher: unknown }).stageLauncher = {
      launch: async (request: StageLaunchRequest) => {
        const result = await launch(request)
        if (result.ok) await ctx.stores.runs.start(repoId, runOf({ id: `run-of-${result.sessionKey}`, stage: request.stage, item: { kind: request.kind, number: request.number }, agent: request.agent, model: request.model, title: request.title, sessionKey: result.sessionKey, startedAt: ctx.clock.now().toISOString() }))
        return result
      },
    }
  }
  await ctx.ready
  if (entry !== undefined && isReadyEntry(entry)) {
    const owner = options.owner ?? 'none'
    if (owner !== 'none') await ctx.fs.writeText(pathOps.join(entry.path, '.port', 'cockpit.json'), JSON.stringify({ repo: entry.config.repo, owner: owner === 'app' ? 'app' : 'terminal', since: '2026-01-01T00:00:00.000Z' }))
    await ctx.stores.runStates.set([entry.id], options.runState ?? 'dispatching', ctx.clock.now().toISOString())
  }
  return Object.assign(ctx, { github, watcher, wire: live })
}

/** Runs an action exactly as the router does: parse the raw request, then `run`. */
export async function callAction<N extends ActionName>(ctx: AppContext, name: N, input?: ActionInput<N>): Promise<ActionOutput<N>> {
  const action = actions.find((candidate) => candidate.name === name)
  if (action === undefined) throw new Error(`no action named '${name}'`)
  return (await runAction(ctx, action, input)) as ActionOutput<N>
}
