// The composition root: everything an action may touch, built once at startup, one block per service.
import { app, BrowserWindow, session, shell } from 'electron'
import { join } from 'node:path'
import type { EventMap, EventName } from '@/main/app/events'
import { chooseDirectory, chooseFolder, chooseSavePath } from '@/main/app/shell/dialogs'
import { createDenialLedger } from '@/main/pipeline/denials/store'
import { createStackApprovals } from '@/main/pipeline/stack-approvals/store'
import { createModelReadings, type ModelReadingStore } from '@/main/sessions/runtime/model-readings'
import { createIncidentLog } from '@/main/pipeline/incidents/log'
import { createRunStateStore } from '@/main/pipeline/state/run-state'
import { createRunStore } from '@/main/pipeline/state/run-store'
import { createPipelineStateStore, PIPELINE_STATE_FILE } from '@/main/pipeline/state/store'
import { pathOps } from '@/main/platform/paths'
import { createRecentsStore } from '@/main/features/folders/recents'
import { createForceDispatch, createRefreshMemo, createRerunMemo, createStackLinkMemo, createUnknownStreaks } from '@/main/pipeline/tick/ledger'
import type { PipelineMemos } from '@/main/pipeline/context'
import { createWorkerEngine } from '@/main/worker/client'
import { createAutoPlanner } from '@/main/dispatch/auto-plan'
import { createDispatcher } from '@/main/dispatch/dispatcher'
import { bridgeBinDir, bundledArtifactsScript, stageBundleRoot } from '@/main/dispatch/stage/bundle'
import { createStageLauncher } from '@/main/dispatch/stage/launcher'
import { createInterruptedSweeper } from '@/main/dispatch/stage/sweep'
import { createAutoRestore } from '@/main/features/session/auto-restore'
import type { StateEngine } from '@/main/pipeline/context'
import { createGithubTracker } from '@/main/github/tracker'
import { createViewerReader } from '@/main/github/viewer'
import { createRoutedTracker } from '@/main/app/tracker'
import { createLinearTracker } from '@/main/linear/tracker'
import type { Tracker } from '@/types/tracker'
import { createLinearSetupGate } from '@/main/linear/setup-gate'
import { createPlatform, hostFs, type Platform, type PlatformHost } from '@/main/platform'
import { nativeNotify } from '@/main/platform/notify'
import { createMockupCapture } from '@/main/platform/capture'
import { createGithubBinding } from '@/main/platform/github-binding'
import { githubAuth as defaultGithubAuth } from '@/main/platform/github-auth'
import { createSecretStore } from '@/main/platform/secrets'
import { createInstallationTokenCache } from '@/main/github/identity/token-cache'
import { withRepoTokens } from '@/main/pipeline/token-engine'
import themeCss from '@/renderer/styles/theme.css?raw'
import { electronCipher } from '@/main/platform/safe-storage'
import { createRepos, type Repos } from '@/main/repos'
import { createPipelineWatcher } from '@/main/pipeline/board/watcher'
import { sessionEnvFor } from '@/main/app/session-env'
import { pushSessionBranch } from '@/main/app/session-push'
import { createTokenBridge } from '@/main/platform/token-bridge'
import { createHostedStore } from '@/main/sessions/hosting/store'
import { createHostingPersistence } from '@/main/sessions/hosting/persist'
import { createSessionIndex } from '@/main/sessions/hosting/session-index'
import { createNotifier } from '@/main/sessions/hosting/notify'
import { createUsageLedger } from '@/main/sessions/hosting/usage-ledger'
import { createSessionMenuRefresher } from '@/main/app/shell/session-menu'
import { createUpdate } from '@/main/features/update/create'
import { createFileDownloader } from '@/main/platform/download'
import { createNativeUpdater } from '@/main/platform/native-updater'
import type { RestartSeams } from '@/types/update'
import type { DenialLedgerStore } from '@/types/denial-ledger'
import type { AutoPlanner, Dispatcher, RunStateStore } from '@/types/dispatch'
import type { HostedStore } from '@/types/hosting'
import type { LinearSetupGate } from '@/types/linear'
import type { PipelineStateStore } from '@/types/pipeline-state'
import type { PipelineWatcher } from '@/types/state'
import type { SessionIndex } from '@/types/session-index'
import type { RunStore, StageLauncherHandle } from '@/types/stage'
import type { IncidentLog } from '@/types/incidents'
import type { RecentsStore } from '@/types/workspace'
import type { UsageLedger } from '@/types/settings'
import type { AppCommand } from '@/utils/shell/commands'
import type { ErrorReporter, Telemetry } from '@/types/telemetry'
import { createScopeSnapshots, type ScopeSnapshotStore } from '@/main/features/flow/scope/snapshot-store'
import { createErrorReporter } from '@/main/features/telemetry/errors'
import { createPosthogSink } from '@/main/platform/posthog'
import { createTelemetryConsent } from '@/main/features/telemetry/consent'
import { loadInstallId } from '@/main/features/telemetry/install-id'
import { createTelemetry } from '@/main/features/telemetry/service'
import { createUsageSnapshot } from '@/main/features/telemetry/snapshot'
import { deviceProperties } from '@/utils/telemetry/device'
import { createFunnel, type Funnel } from '@/main/features/telemetry/funnel'
import { recordLaunch } from '@/main/features/telemetry/launch'
import { probeTools } from '@/main/features/telemetry/tools'
import { createIdentityService } from '@/main/github/identity/service'
import type { IdentityService } from '@/types/identity'
import type { ViewerLoginRead } from '@/types/tracker'
import type { GithubAuthClient } from '@/types/platform'
import type { TokenProvider } from '@/types/token'

export type AppContext = Platform & {
  /** The GitHub identity: device-flow sign-in, silent refresh, sign-out. */
  readonly identity: IdentityService
  /** Per-repo installation token cache. Main-only; never sent through IPC. */
  readonly tokenCache: TokenProvider
  /** The operator's signed-in login, resolved from the identity service. */
  readonly operatorLogin: () => Promise<ViewerLoginRead>
  /** The app's bundled stage-prompts directory; flow prompts live under `flows/`. */
  readonly stagePrompts: string
  /** The app's bundled `artifacts.mjs`, run by stage sessions and by scope's mockup publish. */
  readonly artifactsScript: string
  /** The one broadcast to every renderer window. */
  readonly emit: <E extends EventName>(event: E, payload: EventMap[E]) => void
  readonly repos: Repos
  readonly tracker: Tracker
  readonly linearSetup: LinearSetupGate
  readonly telemetry: Telemetry
  readonly errorReports: ErrorReporter
  readonly funnel: Funnel
  readonly stores: {
    readonly runStates: RunStateStore
    readonly sessionIndex: SessionIndex
    readonly scopeSnapshots: ScopeSnapshotStore
    readonly usageLedger: UsageLedger
    readonly runs: RunStore
    readonly denialLedger: DenialLedgerStore
    readonly recents: RecentsStore
    readonly pipelineState: PipelineStateStore
    readonly incidentLog: IncidentLog
    readonly telemetryConsent: ReturnType<typeof createTelemetryConsent>
    readonly modelReadings: ModelReadingStore
  }
  readonly live: {
    readonly watcher: PipelineWatcher
    readonly hostedStore: HostedStore
    readonly dispatcher: Dispatcher
    readonly stageLauncher: StageLauncherHandle
    readonly engine: StateEngine
    readonly notifier: ReturnType<typeof createNotifier>
    readonly sessionMenu: ReturnType<typeof createSessionMenuRefresher>
    readonly update: ReturnType<typeof createUpdate>
    readonly autoPlanner: AutoPlanner
    readonly memos: PipelineMemos
    readonly stageSweeper: ReturnType<typeof createInterruptedSweeper>
    readonly autoRestore: ReturnType<typeof createAutoRestore>
    /** Stops the dispatcher and closes the worker. */
    readonly shutdown: () => void
  }
}

function emit<E extends EventName>(event: E, payload: EventMap[E]): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(event, payload)
  }
}

/** The app menu's own click handler — the menu has no other way to reach the renderer. */
export function broadcastAppCommand(command: AppCommand): void {
  emit('app.command', command)
}

export function createAppContext(restart: RestartSeams, options?: { readonly identity?: IdentityService; readonly githubAuth?: GithubAuthClient }): AppContext {
  const userData = app.getPath('userData')
  const clock = { now: () => new Date() }
  const secrets = createSecretStore({ fs: hostFs, file: pathOps.join(userData, 'secrets.json'), cipher: electronCipher })
  const githubAuth = options?.githubAuth ?? defaultGithubAuth
  // A sign-in re-reads GitHub at once, instead of waiting out a failed repository's backoff.
  const identity = options?.identity ?? createIdentityService({ githubAuth, secrets, clock, onSignedIn: () => void ctx.live.watcher.refresh({ source: 'github' }) })
  const tokenCache = createInstallationTokenCache({ identity, githubAuth, clock })
  const bridge = createTokenBridge({ mint: (repo) => tokenCache.get(repo) })
  const binding = createGithubBinding(tokenCache, identity)
  const host: PlatformHost = {
    paths: { userData, temp: app.getPath('temp'), logs: app.getPath('logs') },
    info: () => ({ app: app.getVersion(), electron: process.versions.electron, node: process.versions.node, chromium: process.versions.chrome, commit: __PORT_BUILD_COMMIT__, releaseBuild: __PORT_RELEASE_BUILD__ }),
    dialogs: { chooseDirectory, chooseFolder, chooseSavePath },
    notify: nativeNotify,
    capture: createMockupCapture(themeCss),
    openPath: (path) => shell.openPath(path),
    cipher: electronCipher,
    updates: {
      isPackaged: app.isPackaged,
      installHost: { platform: process.platform, arch: process.arch, appImage: process.env['APPIMAGE'], arm64Translation: app.runningUnderARM64Translation },
      downloadsDir: () => app.getPath('downloads'),
      download: (request) => createFileDownloader(session.defaultSession)(request),
      open: (path) => shell.openPath(path),
      reveal: (path) => shell.showItemInFolder(path),
      native: createNativeUpdater,
    },
  }
  const platform = createPlatform(host, binding, clock)
  const operatorLogin = createViewerReader(identity)
  const repos = createRepos(platform)
  const linearSetup = createLinearSetupGate(platform)
  // Built first: both stores report from the one place each transition commits.
  const telemetry = createTelemetry({
    sink: createPosthogSink(__PORT_TELEMETRY_KEY__),
    device: deviceProperties({ appVersion: app.getVersion(), platform: process.platform, systemVersion: process.getSystemVersion(), arch: process.arch, electronVersion: process.versions.electron, releaseBuild: __PORT_RELEASE_BUILD__ }),
    identity: () => loadInstallId(platform, () => globalThis.crypto.randomUUID()),
  })
  const errorReports = createErrorReporter({ telemetry, clock: platform.clock })
  // Loading it once at boot marks every run a lost process left open `crash`.
  const pipelineState = createPipelineStateStore({ ...platform, telemetry })
  const tracker = createRoutedTracker(platform, {
    github: createGithubTracker({ ...platform, operatorLogin }),
    linear: createLinearTracker({ ...platform, linearSetup, githubViewer: operatorLogin }),
    repos,
    records: (repoId, number) => (pipelineState.ticket(repoId, { kind: 'issue', number }) !== null ? 'tracked' : pipelineState.tickets(repoId) === null ? 'unknown' : 'untracked'),
  })

  const recents = createRecentsStore(platform, { dir: userData })

  const incidentLog = createIncidentLog(platform)

  const runs = createRunStore({ store: pipelineState, newId: () => globalThis.crypto.randomUUID(), now: platform.clock.now })
  const runStates = createRunStateStore(pipelineState, pathOps.join(userData, PIPELINE_STATE_FILE))
  const denialLedger = createDenialLedger(platform)

  const sessionIndex = createSessionIndex({ path: join(userData, 'session-index.json'), readJson: platform.fs.readJson, writeJsonAtomic: platform.fs.writeJsonAtomic, now: platform.clock.now })
  const sessionIndexLoaded = sessionIndex.load()

  const usageLedger = createUsageLedger({ path: join(userData, 'usage-ledger.json'), readJson: platform.fs.readJson, writeJsonAtomic: platform.fs.writeJsonAtomic, now: platform.clock.now, bootId: globalThis.crypto.randomUUID() })
  const usageLedgerLoaded = usageLedger.load()

  // `live` is assigned once every service exists; a read before then is a construction-order bug.
  let live: AppContext['live'] | null = null
  const telemetryConsent = createTelemetryConsent(platform, telemetry)
  const modelReadings = createModelReadings(platform)
  const stores: AppContext['stores'] = { runStates, sessionIndex, scopeSnapshots: createScopeSnapshots(platform), usageLedger, runs, denialLedger, recents, pipelineState, incidentLog, telemetryConsent, modelReadings }
  const tools = probeTools(platform, telemetry.enabled)
  const bundleInput = { isPackaged: app.isPackaged, mainDir: __dirname, resourcesPath: process.resourcesPath }
  const ctx: AppContext = {
    ...platform,
    identity,
    tokenCache,
    operatorLogin,
    stagePrompts: stageBundleRoot(bundleInput),
    artifactsScript: bundledArtifactsScript(bundleInput),
    emit,
    repos,
    tracker,
    linearSetup,
    telemetry,
    errorReports,
    funnel: createFunnel(telemetry, tools.then((probe) => probe.versions)),
    stores,
    get live() {
      if (live === null) throw new Error('ctx.live read during construction')
      return live
    },
  }

  const { close: closeOffload, ...workerEngine } = createWorkerEngine(platform, { onRespawn: () => void ctx.live.watcher.refresh() })
  const engine = withRepoTokens(workerEngine, tokenCache)

  const notifier = createNotifier({ notify: platform.notify, repos, emit }, () => hostedStore.notificationPrefs())

  const hostedStore = createHostedStore(platform, {
    listSessions: () => engine.listSessions(),
    persistence: createHostingPersistence({ dir: userData, fs: platform.fs }),
    onStatus: (snapshot) => {
      emit('session.status', snapshot)
      sessionIndex.observe(snapshot)
      usageLedger.observe(snapshot)
      notifier.observe(snapshot)
      stageLauncher.observe(snapshot)
      sessionMenu.refresh()
    },
    onEntries: (delta) => emit('session.entries', delta),
    sessionEnv: (cwd, repoId) => sessionEnvFor({ ...platform, repos, bin: bridgeBinDir(bundleInput), userData }, bridge, cwd, repoId),
    push: (request) => pushSessionBranch({ ...platform, repos }, request),
    telemetry,
    onModelReading: (reading) => {
      void modelReadings.record(reading).then(
        (changed) => {
          if (changed) emit('runtime.modelReadings', modelReadings.list())
        },
        (error: unknown) => console.error('[model-readings] could not record a reading', error),
      )
    },
  })
  const sessionMenu = createSessionMenuRefresher({ emit }, hostedStore)
  const memos: PipelineMemos = { unknownStreaks: createUnknownStreaks(), refreshMemo: createRefreshMemo(), rerunMemo: createRerunMemo(), stackLinkMemo: createStackLinkMemo(), forceDispatch: createForceDispatch(), stackApprovals: createStackApprovals(platform) }
  const stageLauncher = createStageLauncher(ctx, ctx.stagePrompts, ctx.artifactsScript)
  const dispatcher = createDispatcher(ctx)
  const autoPlanner = createAutoPlanner(ctx)
  const stageSweeper = createInterruptedSweeper(ctx)
  const autoRestore = createAutoRestore(ctx)
  const usageSnapshot = createUsageSnapshot(ctx, { loaded: Promise.allSettled([sessionIndexLoaded, usageLedgerLoaded]) })

  // One watcher for the process lifetime. `onTick` fires only on a fresh poll, never awaited.
  const watcher = createPipelineWatcher(ctx, {
    onSnapshot: (snapshot) => {
      emit('board.update', snapshot)
      void autoPlanner.consider(snapshot)
    },
    onTick: (snapshot) => {
      void dispatcher.consider(snapshot)
      void stageSweeper.consider(snapshot, dispatcher.status())
      usageSnapshot.consider(snapshot)
    },
  })

  const update = createUpdate({ ...platform, telemetry }, restart)

  live = {
    watcher,
    hostedStore,
    dispatcher,
    stageLauncher,
    engine,
    notifier,
    sessionMenu,
    update,
    autoPlanner,
    memos,
    stageSweeper,
    autoRestore,
    shutdown: () => {
      dispatcher.shutdown()
      void closeOffload()
      void bridge.close()
    },
  }

  void autoRestore.run()
  void update.service.check('startup')
  void recordLaunch(ctx, tools)

  return ctx
}
