import type { ProjectedDelta, ContentBlock } from '@/types/hosting'
import type { StageAgentLaunch } from '@/types/stage'

// One hosted session: builds options, opens the query, runs the pump loop. The ring
// exists only so a renderer attaching mid-stream is not blank; the on-disk transcript is the history.
import type { HostedHandle } from '@/types/hosting'
import type { FlowLaunch } from '@/types/flow'
import type { HostedQueryFn, McpSdkServerConfigWithInstance, SDKMessage } from '@/main/platform/sdk'
import type {
  HostedSessionSnapshot,
  SessionDefaults,
  SessionEnd,
  SessionEntriesDelta,
  SessionEventEnvelope,
  SessionHistory,
  SessionKey,
  SessionOrigin,
  SessionPhase,
  SessionRateLimit,
  SessionStartMode,
} from '@/types/hosting'
import type { RepoId } from '@/utils/repos'
import type { SessionWorkspace } from '@/types/workspace'
import type { RecordedHandback, SessionResult, StageTag } from '@/types/stage-session'
import { ASK_HUMAN_TOOL, type AskHuman } from '@/main/sessions/hosting/ask-human-tool'
import type { RecordHandback } from '@/main/sessions/hosting/handback-tools'
import type { AskQuestion } from '@/utils/hosting/controls'
import { flowPromptOf } from '@/utils/flow/prompt'
import { createHostedInput } from '@/main/sessions/hosting/input'
import { buildSessionOptions } from '@/main/sessions/hosting/options'
import { classifyEnd } from '@/main/sessions/hosting/classify'
import { createControlsTracker } from '@/main/sessions/hosting/controls'

import { createPermissionBroker } from '@/main/sessions/hosting/permissions'
import { stagePolicy } from '@/main/sessions/hosting/stage-policy'
import { stageCardsOf } from '@/main/sessions/hosting/present-plan-tool'
import { flowPolicy, flowToolName, type FlowCardTool } from '@/main/sessions/hosting/flow-policy'
import { createHookDenialTracker } from '@/main/sessions/hosting/hook-denials'
import { createSendQueue } from '@/main/sessions/hosting/send-queue'
import { createSessionProjector } from '@/main/sessions/hosting/project'

import { createCapabilityTracker } from '@/main/sessions/hosting/capabilities'
import { createTaskTracker } from '@/main/sessions/hosting/tasks'
import { readRateLimit } from '@/main/sessions/hosting/rate-limit'
import { readResult } from '@/main/sessions/hosting/result'
import { readUsage, withContextWindow, type UsageReading } from '@/main/sessions/hosting/usage'
import { readContextWindow } from '@/main/sessions/hosting/context-window'
import { readPlanUsage } from '@/main/sessions/hosting/plan-usage'

import { promptTitle } from '@/main/sessions/hosting/title'
import { buildUserContent } from '@/main/sessions/hosting/content'

import { composeInvocation, validateCommandName } from '@/main/sessions/hosting/verify'

import { pathOps } from '@/main/platform/paths'

export type { HostedQuery } from '@/main/platform/sdk'

/** The bounded replay ring's size — never a growing per-session array. */
export const REPLAY_LIMIT = 500

/** How long `close()` waits for the generator to finish on its own after
 *  the input iterator ends, before forcing `query.close()`. */
export const CLOSE_GRACE_MS = 5_000

interface CreateHostedHandleParams {
  readonly sessionKey: SessionKey
  readonly repoId: RepoId | null
  readonly workspace: SessionWorkspace
  readonly mode: SessionStartMode
  readonly cwd: string
  readonly executablePath: string
  readonly now: () => number
  readonly onEvent: (envelope: SessionEventEnvelope) => void
  readonly onStatus: (snapshot: HostedSessionSnapshot) => void
  /** The restore path's own resolved title, `null` otherwise; set once and never overwritten. */
  readonly initialTitle: string | null
  readonly defaults: SessionDefaults
  /** Non-null replaces the SDK's inherited environment; see `buildSessionOptions`. */
  readonly env: Readonly<Record<string, string | undefined>> | null
  /** Fired exactly once, the first time `init` reports the real `claudeSessionId`. */
  readonly onSessionId?: (claudeSessionId: string, reported: { readonly model?: string; readonly cliVersion?: string }) => void
  /** One delta per message that produced a visible change, plus one per `send()`. */
  readonly onEntries?: (delta: SessionEntriesDelta) => void
  /** Read before spawn and kept frozen on the handle for its whole life. */
  readonly history: SessionHistory
  /** Non-null only for a stage session: carried on the snapshot, drives `buildSessionOptions`'s stage branch, and builds the `stagePolicy` the permission broker consults first. */
  readonly stage: { readonly tag: StageTag; readonly agent: StageAgentLaunch; readonly instructionsRoot: string; readonly runId: string; readonly portServer: (hooks: { readonly record: RecordHandback; readonly ask: AskHuman; readonly explain: (path: string, reason: string) => void }) => McpSdkServerConfigWithInstance; readonly model: string; readonly sessionRequiredPaths: readonly string[]; readonly editAllow: readonly string[]; readonly disabledPlugins: readonly string[]; readonly skills: readonly string[]; readonly onDeny?: (toolName: string, input: Readonly<Record<string, unknown>>) => void; readonly onAsk?: (questions: readonly AskQuestion[] | null) => void; readonly presentPlan?: () => Promise<{ readonly ok: true } | { readonly ok: false; readonly message: string }> } | null
  /** Non-null only for a flow session: carried on the snapshot, and builds the `flowPolicy` the broker and the PreToolUse hook both enforce. `mcpServer` is `null` when the flow declares no tools. */
  readonly flow: (FlowLaunch & { readonly mcpServer: McpSdkServerConfigWithInstance | null }) | null
}

function resumeTargetFor(mode: SessionStartMode): string | null {
  return mode.kind === 'resume' || mode.kind === 'resume-at' ? mode.sessionId : null
}

function originFor(mode: SessionStartMode): SessionOrigin {
  switch (mode.kind) {
    case 'fresh':
      return { kind: 'fresh' }
    case 'resume':
      return { kind: 'resumed', from: mode.sessionId }
    case 'resume-at':
      return { kind: 'resumed', from: mode.sessionId }
    case 'fork':
      return { kind: 'forked', from: mode.sessionId, atMessageUuid: null }
    case 'fork-at':
      return { kind: 'forked', from: mode.sessionId, atMessageUuid: mode.messageUuid }
  }
}

/** A runtime-native deadline, never a manually scheduled callback. */
function grace(ms: number): Promise<void> {
  return new Promise((resolve) => {
    AbortSignal.timeout(ms).addEventListener('abort', () => resolve(), { once: true })
  })
}

export function createHostedHandle(params: CreateHostedHandleParams, query: HostedQueryFn): HostedHandle {
  const input = createHostedInput()
  const controls = createControlsTracker({ defaults: params.defaults, onChange: () => emitStatus() })
  // Created before buildSessionOptions so an un-preapproved tool call routes through canUseTool, not a silent auto-deny.
  const pauseToolNames = params.flow === null ? [] : params.flow.tools.filter((tool) => tool.pause === true || tool.card !== undefined).map((tool) => tool.name)
  const cards: Record<string, FlowCardTool> = params.stage !== null ? stageCardsOf(params.stage) : {}
  for (const tool of params.flow?.tools ?? []) if (tool.card !== undefined) cards[flowToolName(tool.name)] = tool.card
  const flowDecide =
    params.flow === null ? null : flowPolicy({ cwd: params.cwd, writePaths: params.flow.writePaths, ...(params.flow.fenceHint !== undefined ? { fenceHint: params.flow.fenceHint } : {}), toolNames: params.flow.tools.map((tool) => tool.name), ...(params.flow.builtInTools !== undefined ? { builtInTools: params.flow.builtInTools } : {}), pauseToolNames, cards, pathOps })
  const broker = createPermissionBroker({
    now: params.now,
    onChange: () => emitStatus(),
    onPlanApproved: (mode) => controls.adoptApprovedMode(mode),
    onCardApproved: (approval) => params.flow?.onApproved?.(approval),
    cards,
    ...(params.stage !== null ? { policy: stagePolicy({ cwd: params.cwd, sessionRequiredPaths: params.stage.sessionRequiredPaths, editAllow: params.stage.editAllow, pathOps }), onDeny: params.stage.onDeny } : flowDecide !== null ? { policy: flowDecide } : {}),
  })
  // Cleared when a new user turn enters the SDK input, so a block recorded last turn never classifies the next one.
  let recordedHandback: RecordedHandback | null = null
  const stageRunId = params.stage?.runId
  let reportedAskId: string | null = null
  // Reports the oldest pending ask_human call, and only when it is a different one than last time.
  function reportAsking(): void {
    const oldest = broker.pending().find((entry) => entry.toolName === ASK_HUMAN_TOOL)
    const askId = oldest?.permissionId ?? null
    if (askId === reportedAskId) return
    reportedAskId = askId
    params.stage?.onAsk?.(oldest?.interaction?.kind === 'question' ? oldest.interaction.questions : null)
  }
  const portServer =
    params.stage === null || stageRunId === undefined
      ? null
      : params.stage.portServer({
          record: (record) => {
            recordedHandback = { ...record, runId: stageRunId, at: params.now() }
            emitStatus()
          },
          explain: (path, reason) => broker.explain(path, reason),
          ask: (questions, signal) => {
            const outcome = broker.ask({ toolName: ASK_HUMAN_TOOL, questions, signal })
            reportAsking()
            return outcome.finally(reportAsking)
          },
        })
  const options = buildSessionOptions({
    mode: params.mode,
    cwd: params.cwd,
    executablePath: params.executablePath,
    canUseTool: broker.canUseTool,
    defaults: params.defaults,
    stage: params.stage === null || portServer === null ? null : { ...params.stage, portServer },
    flow: params.flow === null || flowDecide === null ? null : { agent: params.flow.agent, definition: params.flow.definition, mcpServer: params.flow.mcpServer, toolNames: params.flow.tools.map((tool) => tool.name), pauseToolNames, policy: flowDecide },
    env: params.env,
  })
  const startedAt = new Date(params.now()).toISOString()
  const projector = createSessionProjector({ cwd: params.cwd, savedPrompt: params.stage?.agent.selfContained === true ? params.stage.agent.definition.prompt : flowPromptOf(params.flow, params.mode) })
  const capabilities = createCapabilityTracker({ onChange: () => emitStatus(), stage: params.stage !== null })
  const tasks = createTaskTracker()
  const sendQueue = createSendQueue()
  // The guard hook denies an off-allowlist Bash call before `canUseTool`, so only the result in the stream shows it.
  const hookDenials = params.stage?.onDeny !== undefined ? createHookDenialTracker() : null

  function emitEntries(delta: ProjectedDelta | null): void {
    if (delta === null) return
    params.onEntries?.({ sessionKey: params.sessionKey, ...delta })
  }

  let phase: SessionPhase = 'starting'
  let claudeSessionId: string | null = null
  let queuedAfterInterrupt: number | null = null
  let end: SessionEnd | null = null
  let titled: boolean | null = null
  let title: string | null = params.initialTitle
  let rateLimit: SessionRateLimit | null = null
  let usageReading: UsageReading | null = null
  let lastResult: SessionResult | null = null
  let operatorJoinedAt: string | null = null
  let closeRequested = false
  let seq = 0
  const ring: SessionEventEnvelope[] = []
  let droppedBefore = 0

  function snapshot(): HostedSessionSnapshot {
    return {
      sessionKey: params.sessionKey,
      claudeSessionId,
      repoId: params.repoId,
      workspace: params.workspace,
      phase,
      origin: originFor(params.mode),
      startedAt,
      queuedAfterInterrupt,
      end,
      titled,
      pendingPermissions: broker.pending(),
      capabilities: capabilities.current(),
      title,
      rateLimit,
      controls: controls.current(),
      models: controls.models(),
      usage: usageReading?.usage ?? null,
      backgroundTasks: tasks.current(),
      stage: params.stage?.tag ?? null,
      flow: params.flow?.tag ?? null,
      lastResult,
      recordedHandback,
      operatorJoinedAt,
      queuedSends: sendQueue.current(),
    }
  }

  function emitStatus(): void {
    params.onStatus(snapshot())
  }

  function pushEnvelope(message: unknown, receivedAt: string): void {
    seq += 1
    const envelope: SessionEventEnvelope = { sessionKey: params.sessionKey, seq, receivedAt, message }
    ring.push(envelope)
    if (ring.length > REPLAY_LIMIT) {
      ring.shift()
      droppedBefore += 1
    }
    params.onEvent(envelope)
  }

  /** Read structurally rather than narrowing to `SDKResultMessage` first — both result variants agree on the field's shape. */
  function queuedTurnCountOf(message: SDKMessage): number | undefined {
    return 'queued_turn_count' in message ? (message as { queued_turn_count?: number }).queued_turn_count : undefined
  }

  function applyMessage(message: SDKMessage): void {
    capabilities.observe(message)
    controls.observe(message)
    if (tasks.observe(message)) emitStatus()
    for (const denied of hookDenials?.observe(message) ?? []) params.stage?.onDeny?.(denied.toolName, denied.input)
    const observedAt = new Date(params.now()).toISOString()
    const reading = readRateLimit(message, observedAt)
    if (reading !== null) {
      rateLimit = reading
      emitStatus()
    }
    const nextUsage = readUsage(message, usageReading, observedAt)
    if (nextUsage !== usageReading) {
      usageReading = nextUsage
      // 'result' already emits below; only an assistant-driven change needs its own push.
      if (message.type === 'assistant') emitStatus()
    }
    if (message.type === 'system' && message.subtype === 'init') {
      const firstInit = claudeSessionId === null
      claudeSessionId = message.session_id
      // Only 'starting' -> 'ready' is assigned here, so a send() already in 'streaming' stays there.
      if (phase === 'starting') phase = 'ready'
      if (firstInit && (params.stage !== null || params.flow !== null) && message.permissionMode !== 'default') {
        console.warn(`[hosting] pinned session ${params.sessionKey} started in ${message.permissionMode}; reset to default`)
        pinDefaultMode()
        controls.adoptApprovedMode('default')
      }
      emitStatus()
      if (firstInit) {
        params.onSessionId?.(message.session_id, { model: message.model, cliVersion: message.claude_code_version })
        void refreshContextWindow()
      }
      return
    }
    if (message.type === 'result') {
      const result = readResult(message, observedAt)
      lastResult = result !== null && phase === 'interrupting' ? { ...result, stoppedByOperator: true } : result
      const queuedTurnCount = queuedTurnCountOf(message)
      // A positive queued_turn_count means the next turn already dequeued, so the session is still working.
      if ((phase === 'streaming' || phase === 'interrupting') && !(typeof queuedTurnCount === 'number' && queuedTurnCount > 0)) {
        phase = 'ready'
      }
      if (phase === 'ready' && params.flow?.finished?.() === true && sendQueue.size() === 0) phase = 'closing'
      emitStatus()
      if (phase === 'closing') input.end()
      else if (phase === 'ready') deliverNextQueued()
    }
  }

  /** One held message per turn end, so the next turn starts only after this one's result. */
  function deliverNextQueued(): void {
    const next = sendQueue.shift()
    if (next === null) return
    doSend(buildUserContent(next.text, next.attachments), next.text, next.attachments[0]?.name ?? null)
  }

  // buildSessionOptions sets pathToClaudeCodeExecutable unconditionally, never the SDK's own bundled fallback.
  const stream = query({ prompt: input.stream, options })

  // The agent file's own mode can override the one in options, which would deny a protected edit instead of pausing it.
  function pinDefaultMode(): void {
    stream.setPermissionMode('default').catch((error: unknown) => {
      console.error(`[hosting] could not reset stage session ${params.sessionKey} to the default permission mode`, error)
    })
  }
  if (params.stage !== null || params.flow !== null) pinDefaultMode()

  async function refreshContextWindow(): Promise<void> {
    const window = await readContextWindow(stream, params.sessionKey)
    if (window === null || phase === 'ended') return
    usageReading = withContextWindow(usageReading, window, new Date(params.now()).toISOString())
    emitStatus()
  }
  void capabilities.start(stream)
  void controls.start(stream)

  async function pump(): Promise<void> {
    try {
      for await (const rawMessage of stream) {
        const message = rawMessage as SDKMessage
        const receivedAt = new Date(params.now()).toISOString()
        pushEnvelope(message, receivedAt)
        applyMessage(message)
        // A throw here must never stop the pump — the on-disk transcript still holds the envelope.
        try {
          emitEntries(projector.push(message, receivedAt))
        } catch (error) {
          console.error(`[hosting] projector threw for session ${params.sessionKey}`, error)
        }
      }
      end = { reason: closeRequested && lastResult?.stoppedByOperator === true ? 'closed' : 'completed', exitCode: null, signal: null, message: null, diagnosis: null }
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error)
      const classified = classifyEnd({ text, closeRequested })
      end = { reason: classified.reason, exitCode: classified.exitCode, signal: classified.signal, message: text, diagnosis: classified.diagnosis }
    }
    // An ended session must never report a pending prompt or a stale background task.
    broker.cancelAll()
    tasks.reset()
    sendQueue.clear()
    phase = 'ended'
    emitStatus()
  }

  /** `titleText`/`firstAttachmentName` back `promptTitle`'s own fallback —
   *  `invoke()` passes the composed `/name args` text and no attachment. */
  function doSend(content: string | ContentBlock[], titleText: string, firstAttachmentName: string | null): string {
    if (title === null) title = promptTitle(titleText, firstAttachmentName)
    recordedHandback = null
    const { uuid } = input.push(content)
    emitEntries(projector.recordSend(uuid, content, new Date(params.now()).toISOString()))
    // Streaming input mode accepts a send immediately; the CLI never echoes it back without --replay-user-messages.
    if (phase === 'starting' || phase === 'ready') phase = 'streaming'
    emitStatus()
    return uuid
  }

  /** The first whitespace-delimited token, with its leading `/` stripped —
   *  `null` when the trimmed text does not start with `/`. */
  function leadingCommandName(text: string): string | null {
    const trimmed = text.trimStart()
    if (!trimmed.startsWith('/')) return null
    const token = trimmed.slice(1).split(/\s/, 1)[0]
    return token === undefined || token === '' ? null : token
  }

  const pumpDone = pump()

  return {
    sessionKey: params.sessionKey,
    resumeTarget: resumeTargetFor(params.mode),
    cwd: params.cwd,
    snapshot,
    replay() {
      return { events: [...ring], droppedBefore }
    },
    send(text, attachments = [], source = 'app') {
      const commandName = leadingCommandName(text)
      if (commandName !== null && capabilities.isBlocked(commandName)) {
        return { ok: false, kind: 'blocked-command', name: commandName }
      }
      const holding = phase === 'streaming' || phase === 'interrupting' || sendQueue.size() > 0
      const uuid = holding ? sendQueue.hold(text, attachments, new Date(params.now()).toISOString()).id : doSend(buildUserContent(text, attachments), text, attachments[0]?.name ?? null)
      if (source === 'operator' && params.stage !== null && operatorJoinedAt === null) {
        operatorJoinedAt = new Date(params.now()).toISOString()
      }
      emitStatus()
      return { ok: true, uuid, queued: holding }
    },
    cancelQueued(id) {
      if (phase === 'closing' || phase === 'ended') return { ok: false, kind: 'unknown-session' }
      if (!sendQueue.cancel(id)) return { ok: false, kind: 'not-queued' }
      emitStatus()
      return { ok: true }
    },
    editQueued(id, text) {
      if (phase === 'closing' || phase === 'ended') return { ok: false, kind: 'unknown-session' }
      const commandName = leadingCommandName(text)
      if (commandName !== null && capabilities.isBlocked(commandName)) return { ok: false, kind: 'blocked-command', name: commandName }
      if (!sendQueue.edit(id, text)) return { ok: false, kind: 'not-queued' }
      emitStatus()
      return { ok: true }
    },
    async interrupt() {
      if (phase === 'ended') return queuedAfterInterrupt
      phase = 'interrupting'
      broker.cancelAsks()
      emitStatus()
      const receipt = await stream.interrupt()
      queuedAfterInterrupt = receipt === undefined ? null : receipt.still_queued.length + sendQueue.size()
      emitStatus()
      return queuedAfterInterrupt
    },
    async close() {
      if (phase === 'ended') return
      closeRequested = true
      sendQueue.clear()
      phase = 'closing'
      emitStatus()
      input.end()
      await Promise.race([pumpDone, grace(CLOSE_GRACE_MS)])
      stream.close()
      await pumpDone.catch(() => undefined)
    },
    setTitled(value) {
      titled = value
      emitStatus()
    },
    setTitle(value) {
      if (title !== null) return
      title = value
      emitStatus()
    },
    rename(value) {
      title = value
      emitStatus()
    },
    answerPermission(permissionId, decision, message) {
      return broker.answer(permissionId, decision, message)
    },
    entriesWindow() {
      return projector.window()
    },
    invoke(name, args) {
      if (phase === 'closing' || phase === 'ended') return { ok: false, kind: 'unknown-session' }
      const validation = validateCommandName(name)
      if (!validation.ok) return { ok: false, kind: 'invalid-command', reason: validation.reason }
      if (!capabilities.has(name)) return { ok: false, kind: 'unknown-command', name }
      const composed = composeInvocation(name, args)
      return { ok: true, uuid: doSend(composed, composed, null), queued: true }
    },
    async setControls(patch) {
      if (phase === 'closing' || phase === 'ended') return { ok: false, kind: 'unknown-session' }
      if (claudeSessionId === null) return { ok: false, kind: 'not-ready' }
      const result = await controls.set(stream, patch)
      if (result.ok && patch.model !== undefined) void refreshContextWindow()
      return result
    },
    answerQuestion(permissionId, answers) {
      return broker.answerQuestion(permissionId, answers)
    },
    answerPlan(permissionId, decision) {
      return broker.answerPlan(permissionId, decision)
    },
    answerCard(permissionId, decision) {
      return broker.answerCard(permissionId, decision)
    },
    answerPicks(permissionId, picked) {
      return broker.answerPicks(permissionId, picked)
    },
    history() {
      return params.history
    },
    async stopTask(taskId) {
      if (phase === 'closing' || phase === 'ended') return { ok: false, kind: 'unknown-session' }
      if (!tasks.current().some((task) => task.taskId === taskId)) return { ok: false, kind: 'unknown-task' }
      try {
        await stream.stopTask(taskId)
        return { ok: true }
      } catch (error) {
        return { ok: false, kind: 'stop-failed', message: error instanceof Error ? error.message : String(error) }
      }
    },
    planUsage: () => (phase === 'closing' || phase === 'ended' || claudeSessionId === null ? Promise.resolve(null) : readPlanUsage(stream, params.sessionKey)),
  }
}
