// The process-lifetime hosted-session store main/ipc.ts binds: the session lifecycle over the live handle registry and the persisted settings.
// A start past the current limit returns at-capacity, counted against live handles only.
import type { Platform } from '@/main/platform'
import type { HostedQueryFn } from '@/main/platform/sdk'
import type { SessionWorkspace } from '@/types/workspace'
import type { SessionReader } from '@/types/sessions'
import type { RepoId } from '@/utils/repos'
import type { CardDecision, CardKind } from '@/utils/flow/cards'
import type { CardAnswerResult, PicksAnswerResult, PlanAnswerResult, PlanDecision, QuestionAnswerResult, SessionControls, SetControlsResult } from '@/utils/hosting/controls'
import type { HostingPersistence } from '@/types/hosting-persistence'
import type { ComposerAttachment } from '@/utils/hosting/attachments'
import type { SessionQueueResult } from '@/types/send-queue'
import type { FlowLaunch } from '@/types/flow'
import type {
  HostedStore,
  HostedSessionSnapshot,
  MintedRestorable,
  PermissionDecision,
  PlanUsage,
  SessionAttachResult,
  HostedCloseResult,
  SessionDismissResult,
  SessionEntriesDelta,
  SessionEventEnvelope,
  SessionInterruptResult,
  SessionInvokeResult,
  SessionKey,
  SessionPermissionAnswerResult,
  SessionRestoreResult,
  SessionSendResult,
  SessionStartMode,
  SessionStartResult,
  SessionTaskStopResult,
  StartSessionParams,
  WorktreeChoice,
} from '@/types/hosting'
import type { SessionEditResendResult, SessionRenameResult } from '@/types/session-results'
import type { Telemetry } from '@/types/telemetry'
import type { ModelReading } from '@/utils/runtime/models'
import { DURATION_BUCKETS, bucketOf } from '@/utils/telemetry/properties'
import { sessionKindOf, sessionOutcomeOf } from '@/main/sessions/hosting/session-telemetry'
import { createHostedHandle } from '@/main/sessions/hosting/handle'
import { createPortServer } from '@/main/sessions/hosting/port-server'
import type { AskHuman } from '@/main/sessions/hosting/ask-human-tool'
import type { RecordHandback } from '@/main/sessions/hosting/handback-tools'
import { modeOfStage } from '@/types/stage-labels'
import { createFlowServer } from '@/main/sessions/hosting/flow-server'
import { createHandleRegistry } from '@/main/sessions/hosting/handles'
import { createHostingSettings } from '@/main/sessions/hosting/settings'
import { pickPlanUsage } from '@/main/sessions/hosting/plan-usage-aggregate'
import { readHistory } from '@/main/sessions/hosting/history'
import { forkPoint, forkTitle, titleFork } from '@/main/sessions/hosting/fork'
import { readStageEditAllow } from '@/main/sessions/hosting/stage-allow'
import { readStageDisabledPlugins, readStageSkills } from '@/main/sessions/hosting/stage-plugins'
import { flowPromptOf } from '@/utils/flow/prompt'
import { stagePromptsDir, writeStagePrompt } from '@/main/sessions/hosting/stage-prompt-store'
import { resolveStartTitle } from '@/main/sessions/hosting/title'
import { resolveClaudeExecutable } from '@/main/sessions/runtime/locate'
import { pathOps } from '@/main/platform/paths'
import type { PushRequest, PushResult } from '@/types/push'
import { removeSessionWorktreeAt } from '@/main/repos/worktree/worktree'

export interface HostedStoreOptions {
  /** The engine-routed session list, used for fork titling and a resumed session's start title. */
  readonly listSessions: SessionReader
  readonly persistence: HostingPersistence
  readonly onEvent?: (envelope: SessionEventEnvelope) => void
  readonly onStatus?: (snapshot: HostedSessionSnapshot) => void
  /** Forwarded verbatim to every handle's own `onEntries`. */
  readonly onEntries?: (delta: SessionEntriesDelta) => void
  /** The SDK `env` for a session started in `cwd`, or `null` to inherit the process environment. */
  readonly sessionEnv: (cwd: string, repoId: StartSessionParams['repoId']) => Promise<Readonly<Record<string, string | undefined>> | null>
  /** A stage session's `push` tool. */
  readonly push: (request: PushRequest) => Promise<PushResult>
  readonly telemetry: Pick<Telemetry, 'track'>
  /** What a session's first `init` says the requested model resolved to. */
  readonly onModelReading?: (reading: ModelReading) => void
}

function toSessionKey(bootToken: string, n: number): SessionKey {
  return `hosted-${bootToken}-${String(n)}` as SessionKey
}

export function createHostedStore(ctx: Pick<Platform, 'sdk' | 'run' | 'which' | 'git' | 'fs' | 'clock' | 'claudeHome' | 'paths'>, options: HostedStoreOptions): HostedStore {
  const handles = createHandleRegistry()
  const settings = createHostingSettings(options.persistence, handles.list)
  const now = (): number => ctx.clock.now().getTime()
  const onEvent = options.onEvent ?? (() => undefined)
  const onStatus = options.onStatus ?? (() => undefined)
  const onEntries = options.onEntries ?? (() => undefined)
  const bootToken = globalThis.crypto.randomUUID().slice(0, 8)
  let nextId = 1
  let heldUsage: PlanUsage | null = null
  const ended = new Set<SessionKey>()

  function onHandleStatus(snapshot: HostedSessionSnapshot): void {
    if (snapshot.phase === 'ended' && !ended.has(snapshot.sessionKey)) {
      ended.add(snapshot.sessionKey)
      const seconds = Math.max(0, (now() - Date.parse(snapshot.startedAt)) / 1000)
      options.telemetry.track('session_ended', { kind: sessionKindOf(snapshot), outcome: sessionOutcomeOf(snapshot.end), duration: bucketOf(DURATION_BUCKETS, seconds) })
    }
    onStatus(snapshot)
    handles.noteStatus(snapshot)
    settings.save()
  }

  async function start(params: StartSessionParams): Promise<SessionStartResult> {
    await settings.ensureLoaded()

    if (params.mode.kind === 'resume' || params.mode.kind === 'resume-at') {
      const existing = handles.findAlreadyOpen(params.mode.sessionId)
      if (existing !== null) return { ok: false, kind: 'already-open', sessionKey: existing.sessionKey }
    }

    const flowParams = params.flow ?? null
    if (params.workspace.worktree === null && flowParams === null) {
      const busy = handles.findFolderBusy(params.workspace.folder, (a, b) => pathOps.samePath(a, b))
      if (busy !== null) return { ok: false, kind: 'folder-busy', sessionKey: busy.sessionKey }
    }

    const limit = settings.limit()
    if (handles.liveCount() >= limit) {
      return { ok: false, kind: 'at-capacity', limit }
    }

    const located = await resolveClaudeExecutable(ctx)
    if (!located.ok) {
      return {
        ok: false,
        kind: 'runtime',
        diagnosis: located.kind === 'not-found' ? 'cli-missing' : 'bundled-fallback',
        detail: located.kind === 'bundled-fallback' ? located.path : null,
      }
    }

    const cwd = params.workspace.folder
    const stageParams = params.stage ?? null
    const editAllowRead: Promise<readonly string[]> = stageParams === null ? Promise.resolve([]) : readStageEditAllow(ctx, cwd)
    const disabledPluginsRead: Promise<readonly string[]> = stageParams === null ? Promise.resolve([]) : readStageDisabledPlugins(ctx, cwd)
    const skillsRead: Promise<readonly string[]> = stageParams === null ? Promise.resolve([]) : readStageSkills(ctx, cwd, stageParams.tag.agent)
    const promptsDir = stagePromptsDir(ctx.paths.userData)
    const [sdk, history, editAllow, disabledPlugins, skills, env] = await Promise.all([
      ctx.sdk.load(),
      readHistory(ctx, params.mode, promptsDir),
      editAllowRead,
      disabledPluginsRead,
      skillsRead,
      options.sessionEnv(cwd, params.repoId),
    ])
    const sessionKey = toSessionKey(bootToken, nextId)
    nextId += 1
    const mode = params.mode
    const queryFn: HostedQueryFn = (queryParams) => sdk.query(queryParams)
    const initialTitle = params.initialTitle ?? null
    const stage =
      stageParams === null
        ? null
        : {
            ...stageParams,
            editAllow,
            disabledPlugins,
            skills,
            portServer: (hooks: { readonly record: RecordHandback; readonly ask: AskHuman; readonly explain: (path: string, reason: string) => void }) => createPortServer(sdk, { artifact: { run: ctx.run, cwd, script: stageParams.artifactsScript, pathOps }, mode: stageParams.tag.stage === undefined ? stageParams.tag.agent : modeOfStage(stageParams.tag.agent, stageParams.tag.stage), record: hooks.record, ask: hooks.ask, explain: hooks.explain, push: (branch) => options.push({ cwd, repoId: params.repoId, env, branch }), offerStrongerModel: stageParams.offerStrongerModel }),
          }
    const flow = flowParams === null ? null : { ...flowParams, mcpServer: createFlowServer(sdk, flowParams.tools) }

    const defaults = settings.sessionDefaults()
    function onSessionId(claudeSessionId: string, reported: { readonly model?: string; readonly cliVersion?: string }): void {
      const requested = stageParams?.model ?? defaults.model
      if (requested !== null && reported.model !== undefined && reported.cliVersion !== undefined) {
        options.onModelReading?.({ requested, reported: reported.model, cliVersion: reported.cliVersion, startedAt: handle.snapshot().startedAt })
      }
      settings.dropAdopted(claudeSessionId)
      flowParams?.onSessionId?.(claudeSessionId)
      if (stage?.agent.selfContained === true && mode.kind === 'fresh') {
        void writeStagePrompt(ctx.fs, promptsDir, claudeSessionId, stage.agent.definition.prompt).then((failure) => {
          if (failure !== null) console.error(`[hosting] could not save the system prompt of stage session ${sessionKey}: ${failure}`)
        })
      }
      const flowRecord = flowPromptOf(flowParams, mode)
      if (flowRecord !== null) {
        void writeStagePrompt(ctx.fs, promptsDir, claudeSessionId, flowRecord).then((failure) => {
          if (failure !== null) console.error(`[hosting] could not save the prompt of flow session ${sessionKey}: ${failure}`)
        })
      }
      if (mode.kind === 'fork' || mode.kind === 'fork-at') {
        void titleFork(sdk, options.listSessions, { parentSessionId: mode.sessionId, forkedSessionId: claudeSessionId, cwd }).then((titled) => handles.get(sessionKey)?.setTitled(titled))
      }
      if ((stage !== null || flow !== null) && initialTitle !== null) {
        void sdk.renameSession(claudeSessionId, initialTitle, { dir: cwd }).then(
          () => handles.get(sessionKey)?.setTitled(true),
          () => handles.get(sessionKey)?.setTitled(false),
        )
      }
      settings.save()
    }

    const handle = createHostedHandle(
      {
        sessionKey,
        repoId: params.repoId,
        workspace: params.workspace,
        mode,
        cwd,
        executablePath: located.path,
        now,
        onEvent,
        onStatus: onHandleStatus,
        onSessionId,
        onEntries,
        initialTitle,
        defaults,
        env,
        history,
        stage,
        flow,
      },
      queryFn,
    )
    handles.set(sessionKey, handle)
    options.telemetry.track('session_started', { kind: sessionKindOf(handle.snapshot()) })
    settings.save()

    if (initialTitle === null && mode.kind !== 'fresh') {
      void resolveStartTitle(mode, options.listSessions).then((title) => {
        if (title !== null) handles.get(sessionKey)?.setTitle(title)
      })
    }

    return { ok: true, snapshot: handle.snapshot() }
  }

  function send(sessionKey: SessionKey, text: string, attachments: readonly ComposerAttachment[] = [], options: { readonly source: 'operator' | 'app' } = { source: 'app' }): SessionSendResult {
    const handle = handles.get(sessionKey)
    if (!handle) return { ok: false, kind: 'unknown-session' }
    const result = handle.send(text, attachments, options.source)
    if (!result.ok) return result
    return { ok: true, uuid: result.uuid, queued: result.queued }
  }

  async function interrupt(sessionKey: SessionKey): Promise<SessionInterruptResult> {
    const handle = handles.get(sessionKey)
    if (!handle) return { ok: false, kind: 'unknown-session' }
    const queuedAfterInterrupt = await handle.interrupt()
    return { ok: true, queuedAfterInterrupt }
  }

  async function close(sessionKey: SessionKey): Promise<HostedCloseResult> {
    const handle = handles.get(sessionKey)
    if (!handle) return { ok: false, kind: 'unknown-session' }
    await handle.close()
    return { ok: true }
  }

  function attach(sessionKey: SessionKey): SessionAttachResult {
    const handle = handles.get(sessionKey)
    if (!handle) return { ok: false, kind: 'unknown-session' }
    const { events, droppedBefore } = handle.replay()
    const { entries, firstIndex, partial, pendingSends, revision } = handle.entriesWindow()
    return { ok: true, snapshot: handle.snapshot(), replay: events, droppedBefore, entries, firstIndex, partial, pendingSends, revision, history: handle.history() }
  }

  function stopTask(sessionKey: SessionKey, taskId: string): Promise<SessionTaskStopResult> {
    const handle = handles.get(sessionKey)
    if (!handle) return Promise.resolve({ ok: false, kind: 'unknown-session' })
    return handle.stopTask(taskId)
  }

  function cancelQueued(sessionKey: SessionKey, id: string): SessionQueueResult {
    const handle = handles.get(sessionKey)
    if (!handle) return { ok: false, kind: 'unknown-session' }
    return handle.cancelQueued(id)
  }

  function editQueued(sessionKey: SessionKey, id: string, text: string): SessionQueueResult {
    const handle = handles.get(sessionKey)
    if (!handle) return { ok: false, kind: 'unknown-session' }
    return handle.editQueued(id, text)
  }

  async function closeAll(): Promise<void> {
    // Freezing first keeps the 'closing' phase quitting causes from erasing the persisted set.
    options.persistence.freeze()
    await Promise.all(handles.all().map((handle) => handle.close()))
  }

  function answerPermission(sessionKey: SessionKey, permissionId: string, decision: PermissionDecision, message: string | null): SessionPermissionAnswerResult {
    const handle = handles.get(sessionKey)
    if (!handle) return { ok: false, kind: 'unknown-session' }
    return handle.answerPermission(permissionId, decision, message)
  }

  function invoke(sessionKey: SessionKey, name: string, args: string): SessionInvokeResult {
    const handle = handles.get(sessionKey)
    if (!handle) return { ok: false, kind: 'unknown-session' }
    return handle.invoke(name, args)
  }

  async function setControls(sessionKey: SessionKey, patch: { readonly permissionMode?: SessionControls['permissionMode']; readonly model?: string; readonly effort?: SessionControls['effort'] }): Promise<SetControlsResult> {
    const handle = handles.get(sessionKey)
    if (!handle) return { ok: false, kind: 'unknown-session' }
    return handle.setControls(patch)
  }

  function answerQuestion(sessionKey: SessionKey, permissionId: string, answers: Readonly<Record<string, string>>): QuestionAnswerResult {
    const handle = handles.get(sessionKey)
    if (!handle) return { ok: false, kind: 'unknown-session' }
    return handle.answerQuestion(permissionId, answers)
  }

  function answerPlan(sessionKey: SessionKey, permissionId: string, decision: PlanDecision): PlanAnswerResult {
    const handle = handles.get(sessionKey)
    if (!handle) return { ok: false, kind: 'unknown-session' }
    return handle.answerPlan(permissionId, decision)
  }

  function answerCard(sessionKey: SessionKey, permissionId: string, decision: CardDecision): CardAnswerResult {
    const handle = handles.get(sessionKey)
    if (!handle) return { ok: false, kind: 'unknown-session' }
    return handle.answerCard(permissionId, decision)
  }

  function pendingCardOf(sessionKey: SessionKey, kind: CardKind): string | null {
    const pending = handles.get(sessionKey)?.snapshot().pendingPermissions ?? []
    return pending.find((permission) => permission.interaction?.kind === kind)?.permissionId ?? null
  }

  function answerPicks(sessionKey: SessionKey, permissionId: string, picked: readonly string[]): PicksAnswerResult {
    const handle = handles.get(sessionKey)
    if (!handle) return { ok: false, kind: 'unknown-session' }
    return handle.answerPicks(permissionId, picked)
  }

  async function dismiss(sessionKey: SessionKey, worktree: WorktreeChoice): Promise<SessionDismissResult> {
    const handle = handles.get(sessionKey)
    if (!handle) return { ok: false, kind: 'unknown-session' }
    if (handle.snapshot().phase !== 'ended') return { ok: false, kind: 'still-open' }

    const sessionWorktree = handle.snapshot().workspace.worktree
    if (sessionWorktree !== null && worktree !== 'keep') {
      const outcome = await removeSessionWorktreeAt(ctx, { path: sessionWorktree.path, force: worktree === 'force', reason: 'dismissed' })
      if (outcome.outcome === 'dirty') return { ok: false, kind: 'worktree-dirty' }
      if (outcome.outcome === 'failed') return { ok: false, kind: 'worktree-remove-failed', message: outcome.message }
    }

    handles.forget(sessionKey)
    ended.delete(sessionKey)
    settings.save()
    return { ok: true }
  }

  async function rename(sessionKey: SessionKey, title: string): Promise<SessionRenameResult> {
    const handle = handles.get(sessionKey)
    if (!handle) return { ok: false, kind: 'unknown-session' }
    const claudeSessionId = handle.snapshot().claudeSessionId
    if (claudeSessionId === null) return { ok: false, kind: 'not-ready' }
    try {
      const sdk = await ctx.sdk.load()
      await sdk.renameSession(claudeSessionId, title, { dir: handle.cwd })
      handle.rename(title)
      return { ok: true }
    } catch (error) {
      return { ok: false, kind: 'rename-failed', message: error instanceof Error ? error.message : String(error) }
    }
  }

  async function editResend(sessionKey: SessionKey, messageUuid: string, text: string): Promise<SessionEditResendResult> {
    const source = handles.get(sessionKey)
    if (!source) return { ok: false, kind: 'unknown-session' }
    const snapshot = source.snapshot()
    if (snapshot.stage !== null || snapshot.flow !== null) throw new Error(`session.editResend named stage or flow session ${sessionKey}; the renderer never offers Edit there`)
    if (snapshot.claudeSessionId === null) return { ok: false, kind: 'not-ready' }

    const history = source.history()
    const { entries: live, firstIndex } = source.entriesWindow()
    const earlier = firstIndex === 0 && history.kind === 'loaded' ? history.entries : []
    const fromStart = firstIndex === 0 && (history.kind === 'none' || (history.kind === 'loaded' && history.omittedBefore === 0))
    const point = forkPoint([...earlier, ...live], messageUuid, fromStart)
    if (point.kind === 'missing') return { ok: false, kind: 'prompt-missing' }

    const mode: SessionStartMode = point.kind === 'at' ? { kind: 'fork-at', sessionId: snapshot.claudeSessionId, messageUuid: point.messageUuid } : { kind: 'fresh' }
    const initialTitle = point.kind === 'at' && snapshot.title !== null ? forkTitle(snapshot.title) : null
    const started = await start({ repoId: snapshot.repoId, workspace: snapshot.workspace, mode, initialTitle })
    if (!started.ok) return started

    const sent = send(started.snapshot.sessionKey, text, [], { source: 'operator' })
    return { ok: true, snapshot: started.snapshot, sent }
  }

  async function restore(restoreId: string, resolved: { readonly repoId: RepoId | null; readonly workspace: SessionWorkspace }, flow?: FlowLaunch): Promise<SessionRestoreResult> {
    await settings.ensureLoaded()
    const entry: MintedRestorable | undefined = settings.findRestorable(restoreId)
    if (entry === undefined) return { ok: false, kind: 'unknown-restore' }
    const result = await start({ repoId: resolved.repoId, mode: { kind: 'resume', sessionId: entry.claudeSessionId }, workspace: resolved.workspace, initialTitle: entry.title, ...(flow !== undefined ? { flow } : {}) })
    if (result.ok || result.kind === 'already-open') settings.removeRestorable(restoreId)
    return result
  }

  async function planUsage(): Promise<PlanUsage | null> {
    const live = handles.all().filter((handle) => {
      const snapshot = handle.snapshot()
      return snapshot.phase !== 'closing' && snapshot.phase !== 'ended' && snapshot.claudeSessionId !== null
    })
    const readings = await Promise.all(live.map((h) => h.planUsage()))
    heldUsage = pickPlanUsage(readings, heldUsage, ctx.clock.now())
    return heldUsage
  }

  return {
    planUsage,
    start,
    send,
    interrupt,
    close,
    attach,
    list: handles.list,
    closeAll,
    answerPermission,
    invoke,
    setControls,
    answerQuestion,
    answerPlan,
    answerPicks,
    answerCard,
    pendingCardOf,
    dismiss,
    snapshotOf: (sessionKey) => handles.get(sessionKey)?.snapshot() ?? null,
    cwdOf: (sessionKey) => handles.get(sessionKey)?.cwd ?? null,
    capacity: settings.capacity,
    setLimit: settings.setLimit,
    defaults: settings.defaults,
    setDefaults: settings.setDefaults,
    notificationPrefs: settings.notificationPrefs,
    setNotificationPrefs: settings.setNotificationPrefs,
    rename,
    restorable: settings.restorableList,
    restore,
    discardRestorable: settings.discardRestorable,
    marks: settings.marks,
    setMark: settings.setMark,
    stopTask,
    cancelQueued,
    editQueued,
    editResend,
  }
}
