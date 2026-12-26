// The real StageLauncher: a worktree, a hosted session, a send, and the hand-back watcher that closes and removes it.
import type { StageLaunchRequest, StageLaunchResult } from '@/types/dispatch'
import type { HostedSessionSnapshot, SessionDismissResult, SessionKey, SessionStartResult } from '@/types/hosting'

import type { StageOutcome, StageOutcomeKind } from '@/types/stage-session'
import type { StageAgent } from '@/types/tick'
import type { RepoId } from '@/utils/repos'
import type { AskQuestion } from '@/utils/hosting/controls'
import type { ResolvedStageRoot, StageResumeRequest } from '@/types/stage'
import { canReplan } from '@/utils/pipeline/plan-model'
import { isOpen, type InterruptedReason, type Run, type StagePlanFile } from '@/utils/pipeline/ticket'
import { isRunningSession } from '@/utils/stage/live'
import type { StageLaunchContext } from '@/main/dispatch/context'
import { resumePromptOf } from '@/main/dispatch/stage/recover'
import { loadStageLaunch } from '@/main/dispatch/stage/instructions'
import { pathOps } from '@/main/platform/paths'
import { readStagePrompt, stagePromptsDir } from '@/main/sessions/hosting/stage-prompt-store'
import { isLeftover, restoreLockfiles, workPathsOf } from '@/main/dispatch/stage/leftover'
import { createStageWorktree, dirtyPaths, sweepSessionBranches } from '@/main/repos/worktree/stage-worktree'
import { headSha, removeSessionWorktreeAt } from '@/main/repos/worktree/worktree'
import { createPlanCards } from '@/main/dispatch/stage/plan-card'
import { checksDirtyTree, dirtyHandbackPrompt, handbackNudgePromptOf, isTransientNetworkFailure, missingHandbackStep, SETTLE_FAILED_DETAIL } from '@/main/pipeline/handback'
import { proposedRule } from '@/main/dispatch/stage/rule'
import { LEGACY_STAGE_SYSTEM_PROMPT, loadStageAgentDefinition } from '@/main/dispatch/stage/bundle'
import { classifyHandback } from '@/main/pipeline/handback'
import { stageTitle } from '@/main/sessions/hosting/title'
import { bareTicketLabel } from '@/utils/tickets/ticket'
import { denialProps } from '@/utils/telemetry/denial'
import { isWorktreeCheckout } from '@/main/repos/worktree/worktree'

import type { StageLauncherHandle } from '@/types/stage'

const DENIAL_INPUT_SUMMARY_CAP = 200

function inputSummaryOf(input: Readonly<Record<string, unknown>>): string {
  const text = typeof input.command === 'string' ? input.command : JSON.stringify(input)
  return text.length > DENIAL_INPUT_SUMMARY_CAP ? `${text.slice(0, DENIAL_INPUT_SUMMARY_CAP)}…` : text
}

/** The one place a failed `SessionStartResult` becomes a message for a dispatch record — never re-derived at a second call site. */
function startFailureMessage(result: Extract<SessionStartResult, { readonly ok: false }>): string {
  switch (result.kind) {
    case 'at-capacity':
      return `at capacity (limit ${String(result.limit)})`
    case 'runtime':
      return `runtime problem: ${result.diagnosis}${result.detail !== null ? ` (${result.detail})` : ''}`
    case 'already-open':
      return 'a session already has this id open'
    case 'folder-missing':
      return `the target folder is missing${result.path !== null ? `: ${result.path}` : ''}`
    case 'folder-busy':
      return 'the target folder already has a live session open'
    case 'not-git':
      return 'the target folder is not a git repository'
    case 'worktree-failed':
      return `git worktree add failed: ${result.message}`
    case 'repo-unavailable':
      return `the repository is not available: ${result.reason}`
  }
}

function cleanupFailureDetail(result: Exclude<SessionDismissResult, { readonly ok: true }>): string {
  switch (result.kind) {
    case 'worktree-dirty':
      return 'it has uncommitted changes'
    case 'worktree-remove-failed':
      return result.message.trim()
    case 'unknown-session':
    case 'still-open':
      return `the session could not be dismissed (${result.kind})`
  }
}

/** `bundleRoot` is the app's own `stage-prompts` folder, which a stage session may read; `artifactsScript` is the bundled `artifacts.mjs` its `check_artifact` tool runs. */
export function createStageLauncher(ctx: StageLaunchContext, bundleRoot: string, artifactsScript: string): StageLauncherHandle {
  const runs = ctx.stores.runs
  const tracked = new Map<SessionKey, { readonly repoId: RepoId; readonly runId: string; readonly agent: StageAgent; readonly number: number; readonly path: string; lastSeenResultAt: string | null; sawSessionId: boolean; lastOutcome: StageOutcomeKind | null; blockedIdle: boolean; superseded: boolean; nudged: boolean; dirtyPrompts: number }>()
  const swept = new Set<string>()
  const planCards = createPlanCards(ctx, tracked, finishApprovedPlan)

  // Serializes observe() per session key so two status pushes for the same session never race the hand-back.
  let chain: Promise<void> = Promise.resolve()

  function serialize(fn: () => Promise<void>): void {
    chain = chain.then(fn, fn)
  }

  /** Counts a policy-denied call in the denial ledger. */
  function denialRecorder(params: { readonly repoId: RepoId; readonly agent: StageAgent; readonly number: number }) {
    return (toolName: string, input: Readonly<Record<string, unknown>>): void => {
      const { repoId, agent, number } = params
      const inputSummary = inputSummaryOf(input)
      const rule = proposedRule(toolName, input)
      const at = ctx.clock.now().toISOString()
      void ctx.stores.denialLedger.record(repoId, { rule, at, toolName, inputSummary, agent, number })
      ctx.telemetry.track('command_denied', denialProps(toolName, input, agent))
    }
  }

  /** The questions a session's `ask_human` call is waiting on, kept on its run while pending. */
  function askRecorder(params: { readonly repoId: RepoId; readonly runId: string }) {
    return (questions: readonly AskQuestion[] | null): void => {
      const asking = questions === null ? null : { questions: questions.map(({ header, question }) => ({ header, question })), at: ctx.clock.now().toISOString() }
      void runs.asking(params.repoId, params.runId, asking)
    }
  }

  function replanOf(repoId: RepoId, number: number) {
    return ctx.stores.pipelineState.ticket(repoId, { kind: 'issue', number })?.replan ?? null
  }

  /** What only a plan session gets: its card, and the hand-back to a stronger model while the ticket may still take it. */
  function planParams(params: { readonly repoId: RepoId; readonly runId: string; readonly number: number; readonly worktree: string; readonly models: ResolvedStageRoot['models']; readonly model: string }) {
    const { repoId, runId, number, worktree, models, model } = params
    return {
      presentPlan: planCards.presentHook({ repoId, runId, number, worktree }),
      offerStrongerModel: canReplan({ models, model, replan: replanOf(repoId, number) }),
    }
  }

  /** An operator's or the sweeper's resume: the kept worktree as a session again, its run open once more. */
  async function resume(request: StageResumeRequest): Promise<StageLaunchResult> {
    const { entry, root, prompt } = request
    if (entry.claudeSessionId === null) return { ok: false, kind: 'failed', message: 'the session ended before Claude started it', cause: 'resume' }
    if (!(await isWorktreeCheckout(ctx.git, entry.worktree.path))) return { ok: false, kind: 'failed', message: 'the worktree is no longer a git checkout', cause: 'resume' }

    // Never rebuilt from the live bundle and config: that would change a running session's stage context.
    const saved = await readStagePrompt(ctx.fs, stagePromptsDir(ctx.paths.userData), entry.claudeSessionId)
    const definition = await loadStageAgentDefinition(ctx, { root: bundleRoot, agent: entry.agent, prompt: saved ?? LEGACY_STAGE_SYSTEM_PROMPT })
    if (!definition.ok) return { ok: false, kind: 'failed', message: definition.message, cause: 'resume' }

    const startResult = await ctx.live.hostedStore.start({
      repoId: entry.repoId,
      mode: { kind: 'resume', sessionId: entry.claudeSessionId },
      initialTitle: stageTitle(entry.title ?? bareTicketLabel(root.ticketPrefix, entry.number, entry.kind)),
      workspace: {
        folder: entry.worktree.path,
        root: root.path,
        worktree: { path: entry.worktree.path, branch: entry.worktree.branch },
        base: { sha: entry.worktree.baseSha, label: entry.worktree.branch ?? 'detached' },
      },
      stage: {
        tag: { agent: entry.agent, number: entry.number, kind: entry.kind, stage: entry.stage },
        agent: { name: definition.name, definition: definition.definition, selfContained: saved !== null },
        instructionsRoot: bundleRoot,
        artifactsScript,
        runId: entry.id,
        model: entry.model,
        sessionRequiredPaths: root.sessionRequiredPaths,
        onDeny: denialRecorder({ repoId: entry.repoId, agent: entry.agent, number: entry.number }),
        onAsk: askRecorder({ repoId: entry.repoId, runId: entry.id }),
        ...(entry.agent === 'plan' ? planParams({ repoId: entry.repoId, runId: entry.id, number: entry.number, worktree: entry.worktree.path, models: root.models, model: entry.model }) : {}),
      },
    })
    if (!startResult.ok) {
      if (startResult.kind === 'at-capacity') return { ok: false, kind: 'at-capacity', limit: startResult.limit }
      return { ok: false, kind: 'failed', message: startFailureMessage(startResult), cause: 'resume' }
    }

    const sessionKey = startResult.snapshot.sessionKey
    const sendResult = ctx.live.hostedStore.send(sessionKey, prompt)
    if (!sendResult.ok) {
      await ctx.live.hostedStore.close(sessionKey)
      return { ok: false, kind: 'failed', message: `could not send the resume prompt: ${sendResult.kind}`, cause: 'resume' }
    }

    tracked.set(sessionKey, { repoId: entry.repoId, runId: entry.id, agent: entry.agent, number: entry.number, path: entry.worktree.path, lastSeenResultAt: null, sawSessionId: false, lastOutcome: null, blockedIdle: false, superseded: false, nudged: false, dirtyPrompts: 0 })
    await runs.resumed(entry.repoId, entry.id, sessionKey)
    return { ok: true, sessionKey }
  }

  /** An interrupted entry for this ticket and agent, with its session and worktree intact and no reset still pending, is resumed instead of launched fresh — its work is kept. `null` falls through to a fresh launch. */
  async function resumeInterrupted(request: StageLaunchRequest): Promise<StageLaunchResult | null> {
    const entry = runs.list(request.entry.id).find((e) => e.repoId === request.entry.id && e.number === request.number && e.agent === request.agent && e.stage === request.stage && !isLeftover(e) && e.claudeSessionId !== null && (e.resetsAt === null || Date.parse(e.resetsAt) <= ctx.clock.now().getTime()))
    if (entry === undefined || !(await ctx.fs.exists(entry.worktree.path))) return null
    // A ticket moved to the stronger model never goes back to a run on the weaker one.
    if (entry.agent === 'plan' && entry.model !== request.model && replanOf(entry.repoId, entry.number) !== null) return null
    const { ticketPrefix, sessionRequiredPaths, models } = request.entry.config
    const result = await resume({ entry, root: { path: request.entry.path, sessionRequiredPaths, ticketPrefix, models }, prompt: resumePromptOf(ticketPrefix, entry.kind, entry.number) })
    return result.ok ? result : null
  }

  async function launch(request: StageLaunchRequest): Promise<StageLaunchResult> {
    const root = request.entry.path
    if (!swept.has(root)) {
      swept.add(root)
      void sweepSessionBranches(ctx, root).catch(() => undefined)
    }

    const resumed = await resumeInterrupted(request)
    if (resumed !== null) return resumed

    const wt = await createStageWorktree(ctx, { root, agent: request.agent, number: request.number, integration: request.entry.config.branches.integration, stackBase: request.stackBase, ticketPrefix: request.entry.config.ticketPrefix, target: request.target })
    if (!wt.ok) return { ok: false, kind: 'failed', message: `Couldn't create the stage worktree: ${wt.message}`, cause: 'worktree' }

    if (request.seedPlan !== undefined && request.agent === 'plan') {
      const tempDir = pathOps.join(wt.path, '.temp')
      await ctx.fs.ensureDir(tempDir)
      await ctx.fs.writeText(pathOps.join(tempDir, `plan-${String(request.number)}.md`), request.seedPlan)
    }

    const instructions = await loadStageLaunch(ctx, bundleRoot, request, wt.path, wt.branch)
    if (!instructions.ok) {
      await removeSessionWorktreeAt(ctx, { path: wt.path, force: false, reason: 'launch failed' })
      return { ok: false, kind: 'failed', message: `Couldn't load the stage instructions from the app's bundled stage prompts: ${instructions.message}`, cause: 'instructions' }
    }

    const runId = globalThis.crypto.randomUUID()
    const onDeny = denialRecorder({ repoId: request.entry.id, agent: request.agent, number: request.number })

    const startResult = await ctx.live.hostedStore.start({
      repoId: request.entry.id,
      mode: { kind: 'fresh' },
      initialTitle: stageTitle(request.title),
      workspace: { folder: wt.path, root: request.entry.path, worktree: { path: wt.path, branch: null }, base: { sha: wt.baseSha, label: wt.baseLabel } },
      stage: {
        tag: { agent: request.agent, number: request.number, kind: request.kind, stage: request.stage },
        agent: instructions.agent,
        instructionsRoot: bundleRoot,
        artifactsScript,
        runId,
        model: request.model,
        sessionRequiredPaths: request.entry.config.sessionRequiredPaths,
        onDeny,
        onAsk: askRecorder({ repoId: request.entry.id, runId }),
        ...(request.agent === 'plan' ? planParams({ repoId: request.entry.id, runId, number: request.number, worktree: wt.path, models: request.entry.config.models, model: request.model }) : {}),
      },
    })

    if (!startResult.ok) {
      await removeSessionWorktreeAt(ctx, { path: wt.path, force: false, reason: 'launch failed' })
      if (startResult.kind === 'at-capacity') return { ok: false, kind: 'at-capacity', limit: startResult.limit }
      return { ok: false, kind: 'failed', message: startFailureMessage(startResult), cause: 'start' }
    }

    const sessionKey = startResult.snapshot.sessionKey
    const sendResult = ctx.live.hostedStore.send(sessionKey, instructions.text)
    if (!sendResult.ok) {
      await ctx.live.hostedStore.close(sessionKey)
      await removeSessionWorktreeAt(ctx, { path: wt.path, force: false, reason: 'launch failed' })
      return { ok: false, kind: 'failed', message: `could not send the stage prompt: ${sendResult.kind}`, cause: 'prompt' }
    }

    tracked.set(sessionKey, { repoId: request.entry.id, runId, agent: request.agent, number: request.number, path: wt.path, lastSeenResultAt: null, sawSessionId: false, lastOutcome: null, blockedIdle: false, superseded: false, nudged: false, dirtyPrompts: 0 })
    const run: Run = {
      id: runId,
      stage: request.stage,
      item: { kind: request.kind, number: request.number },
      agent: request.agent,
      model: request.model,
      title: request.title,
      sessionKey,
      claudeSessionId: null,
      worktree: { path: wt.path, branch: null, baseSha: wt.baseSha },
      startedAt: ctx.clock.now().toISOString(),
      endedAt: null,
      outcome: null,
      handback: null,
      costUsd: null,
      operatorJoinedAt: null,
      failure: null,
      interruption: null,
      networkRetries: 0,
      asking: null,
      plan: null,
      leftover: null,
    }
    await runs.start(request.entry.id, run)
    return { ok: true, sessionKey }
  }

  /** Closes an untracked, still-running stage session whose run is no longer open; closing ends the pump, which cancels its pending permissions. */
  function closeIfRunFinished(snapshot: HostedSessionSnapshot): void {
    const { stage, repoId } = snapshot
    if (stage === null || repoId === null || !isRunningSession(snapshot.phase) || tracked.has(snapshot.sessionKey)) return
    const run = runs.runsOf(repoId, stage.kind, stage.number).find((candidate) => candidate.sessionKey === snapshot.sessionKey)
    if (run === undefined || isOpen(run)) return
    const why = run.outcome ?? run.interruption?.reason ?? 'ended'
    console.warn(`[stage] closing session ${snapshot.sessionKey} for ${stage.agent} #${String(stage.number)}: run ${run.id} already ${why}; phase ${snapshot.phase}, ${String(snapshot.pendingPermissions.length)} pending permission(s), hand-back ${snapshot.recordedHandback?.kind ?? 'none'}`)
    serialize(async () => {
      await ctx.live.hostedStore.close(snapshot.sessionKey)
    })
  }

  function sweepFinishedRuns(): void {
    for (const snapshot of ctx.live.hostedStore.list()) closeIfRunFinished(snapshot)
  }

  function observe(snapshot: HostedSessionSnapshot): void {
    const entry = tracked.get(snapshot.sessionKey)
    if (entry === undefined) {
      closeIfRunFinished(snapshot)
      return
    }
    if (entry.lastOutcome === 'completed') return

    if (!entry.sawSessionId && snapshot.claudeSessionId !== null) {
      entry.sawSessionId = true
      void runs.session(entry.repoId, entry.runId, snapshot.claudeSessionId)
    }

    const resultAt = snapshot.lastResult?.at ?? null
    const newResult = resultAt !== null && resultAt !== entry.lastSeenResultAt
    const atEnd = snapshot.phase === 'ended'
    if (!newResult && !atEnd) {
      if (entry.lastOutcome !== 'blocked') return
      if (snapshot.phase !== 'streaming') entry.blockedIdle = true
      else if (entry.blockedIdle) {
        entry.lastOutcome = null
        entry.blockedIdle = false
        ctx.live.dispatcher.recordResumedTurn(entry.repoId, entry.runId)
      }
      return
    }
    entry.lastSeenResultAt = resultAt

    let outcome = classifyHandback({
      lastResult: snapshot.lastResult,
      end: snapshot.end,
      rateLimit: snapshot.rateLimit,
      usage: snapshot.usage,
      phase: snapshot.phase,
      operatorJoinedAt: snapshot.operatorJoinedAt,
      recorded: snapshot.recordedHandback?.runId === entry.runId ? snapshot.recordedHandback : null,
    })
    if (outcome === null) return
    // An operator close ends the run whatever the last turn handed back, bare completion included.
    const bareCompletion = outcome.kind === 'completed' && outcome.handback === null
    if (atEnd && snapshot.end?.reason === 'closed' && (outcome.kind === 'blocked' || bareCompletion)) {
      outcome = { ...outcome, kind: 'interrupted', worktree: 'kept', detail: snapshot.end.reason }
    }

    let reason: InterruptedReason | undefined
    if (atEnd && snapshot.end?.reason === 'closed' && outcome.kind === 'interrupted') reason = 'stopped'
    const step = missingHandbackStep({ outcome, phase: snapshot.phase, nudged: entry.nudged })
    if (step === 'wait') return
    if (step === 'nudge') {
      entry.nudged = true
      if (ctx.live.hostedStore.send(snapshot.sessionKey, handbackNudgePromptOf(entry.agent)).ok) return
    }
    if (step === 'nudge' || step === 'give-up') {
      outcome = { ...outcome, kind: 'interrupted', worktree: 'kept', handback: null, detail: 'no hand-back after one nudge' }
      reason = 'no-handback'
    }
    entry.lastOutcome = outcome.kind
    entry.blockedIdle = outcome.kind === 'blocked' && snapshot.phase !== 'streaming'

    const settled = outcome
    const checkDirty = checksDirtyTree({ agent: entry.agent, outcome, phase: snapshot.phase, prompted: entry.dirtyPrompts })
    serialize(async () => {
      if (checkDirty) {
        const dirty = await dirtyPaths(ctx.git, entry.path)
        const work = dirty === null ? [] : workPathsOf(dirty)
        if (work.length > 0 && ctx.live.hostedStore.send(snapshot.sessionKey, dirtyHandbackPrompt(work)).ok) {
          entry.dirtyPrompts += 1
          entry.lastOutcome = null
          return
        }
      }
      await settle(snapshot.sessionKey, entry.repoId, entry.runId, settled, reason)
      sweepFinishedRuns()
    })
  }

  /** Read before the worktree is removed; only a completed `plan-written` hand-back carries a plan. */
  async function readPlanFile(sessionKey: SessionKey, outcome: StageOutcome): Promise<StagePlanFile | null> {
    const held = tracked.get(sessionKey)
    if (held === undefined || held.agent !== 'plan' || outcome.handback?.token !== 'plan-written') return null
    const read = await ctx.fs.readText(pathOps.join(held.path, '.temp', `plan-${String(held.number)}.md`))
    if (!read.ok) return { kind: 'missing', detail: read.kind === 'not-found' ? null : read.message }
    return read.value.trim() === '' ? { kind: 'empty' } : { kind: 'read', body: read.value }
  }

  /** Removes a closed session's worktree; with `restoreLockfilesFirst`, a worktree dirty with lockfiles only is restored and removed on a retry. */
  async function dismissWorktree(sessionKey: SessionKey, restoreLockfilesFirst = false): Promise<SessionDismissResult> {
    const held = tracked.get(sessionKey)
    const dismissResult = await ctx.live.hostedStore.dismiss(sessionKey, 'remove')
    if (restoreLockfilesFirst && !dismissResult.ok && dismissResult.kind === 'worktree-dirty' && held !== undefined && (await restoreLockfiles(ctx.git, held.path))) {
      return ctx.live.hostedStore.dismiss(sessionKey, 'remove')
    }
    return dismissResult
  }

  /** Ends a plan session the operator approved or replanned: its ticket has already moved on, so the run ends without a hand-back write and `observe` ignores the session's last result. */
  async function finishApprovedPlan(sessionKey: SessionKey, handback: StageOutcome['handback'] = { token: 'plan-written', arg: null }): Promise<void> {
    const entry = tracked.get(sessionKey)
    if (entry === undefined) return
    entry.lastOutcome = 'completed'
    const costUsd = ctx.live.hostedStore.snapshotOf(sessionKey)?.usage?.costUsd ?? null
    await ctx.live.hostedStore.close(sessionKey)
    const dismissResult = await dismissWorktree(sessionKey, true)
    tracked.delete(sessionKey)
    const worktree = dismissResult.ok ? 'removed' : dismissResult.kind === 'worktree-dirty' ? 'kept-dirty' : 'remove-failed'
    const finished: StageOutcome = { kind: 'completed', detail: null, costUsd, resetsAt: null, worktree, operatorJoined: false, handback }
    if (dismissResult.ok) await runs.ended(entry.repoId, entry.runId, finished)
    else await runs.interrupt(entry.repoId, entry.runId, { reason: 'cleanup-failed', detail: cleanupFailureDetail(dismissResult), resetsAt: null, costUsd, outcome: finished })
  }

  /** Ends a run whose ticket merged: the interruption lands first, so the session's final snapshot only cleans up. */
  async function supersede(repoId: RepoId, runId: string): Promise<void> {
    const found = [...tracked.entries()].find(([, entry]) => entry.repoId === repoId && entry.runId === runId)
    if (found?.[1].lastOutcome === 'completed') return
    await runs.interrupt(repoId, runId, { reason: 'superseded-by-merge', detail: null, resetsAt: null, costUsd: null, outcome: null })
    if (found !== undefined) {
      const [sessionKey, entry] = found
      entry.superseded = true
      const closed = await ctx.live.hostedStore.close(sessionKey)
      if (!closed.ok) {
        await dismissWorktree(sessionKey)
        tracked.delete(sessionKey)
      }
    }
    sweepFinishedRuns()
  }

  /** Each write lands before `onOutcome`, so a hand-back is on disk before its label write starts. */
  async function settle(sessionKey: SessionKey, repoId: RepoId, runId: string, outcome: StageOutcome, interruption?: InterruptedReason): Promise<void> {
    if (tracked.get(sessionKey)?.superseded === true) {
      await ctx.live.hostedStore.close(sessionKey)
      await dismissWorktree(sessionKey)
      tracked.delete(sessionKey)
      return
    }
    try {
      if (outcome.kind === 'questions' || outcome.kind === 'blocked') {
        // The session is still open — the run stays open.
        await runs.handback(repoId, runId, outcome)
        ctx.live.dispatcher.recordOutcome(repoId, runId, outcome, null)
        return
      }

      if (outcome.kind === 'completed') {
        await ctx.live.hostedStore.close(sessionKey)
        const plan = await readPlanFile(sessionKey, outcome)
        if (plan !== null) await runs.plan(repoId, runId, plan)
        const heldPath = tracked.get(sessionKey)?.path
        const pushedHead = outcome.handback?.token === 'refreshed' && heldPath !== undefined ? await headSha(ctx.git, heldPath) : null
        const dismissResult = await dismissWorktree(sessionKey, true)
        const worktree = dismissResult.ok ? 'removed' : dismissResult.kind === 'worktree-dirty' ? 'kept-dirty' : dismissResult.kind === 'worktree-remove-failed' ? 'remove-failed' : outcome.worktree
        tracked.delete(sessionKey)
        const finished = { ...outcome, worktree }
        if (dismissResult.ok) await runs.ended(repoId, runId, finished)
        else await runs.interrupt(repoId, runId, { reason: 'cleanup-failed', detail: cleanupFailureDetail(dismissResult), resetsAt: null, costUsd: outcome.costUsd, outcome: finished })
        ctx.live.dispatcher.recordOutcome(repoId, runId, finished, plan, pushedHead)
        return
      }

      // error, usage-limit, interrupted: close the session where needed, keep the worktree, and mark it.
      if (outcome.kind === 'error' || outcome.kind === 'usage-limit' || outcome.kind === 'interrupted') await ctx.live.hostedStore.close(sessionKey)
      tracked.delete(sessionKey)
      // `crash`/`quit` are reserved for a boot-time find and the quit path's own `quitAll`.
      const reason = interruption ?? (outcome.kind === 'usage-limit' ? 'usage-limit' : outcome.kind === 'interrupted' && isTransientNetworkFailure(outcome.detail) ? 'network' : 'error')
      if (outcome.kind === 'usage-limit') ctx.telemetry.track('budget_gate_hit', { gate: 'session_window' })
      await runs.interrupt(repoId, runId, { reason, detail: outcome.detail, resetsAt: outcome.resetsAt, costUsd: outcome.costUsd, outcome })
      ctx.live.dispatcher.recordOutcome(repoId, runId, outcome, null)
    } catch (error) {
      tracked.delete(sessionKey)
      const detail = `${SETTLE_FAILED_DETAIL}: ${error instanceof Error ? error.message : String(error)}`
      const failed: StageOutcome = { kind: 'error', detail, costUsd: outcome.costUsd, resetsAt: null, worktree: 'remove-failed', operatorJoined: outcome.operatorJoined, handback: null }
      await runs.interrupt(repoId, runId, { reason: 'error', detail, resetsAt: null, costUsd: outcome.costUsd, outcome: failed })
      ctx.live.dispatcher.recordOutcome(repoId, runId, failed, null)
    }
  }

  return { launch, observe, resume, supersede, answerPlan: planCards.answerPlan, planCardOf: planCards.planCardOf, holdsPlanSession: planCards.holdsPlanSession }
}
