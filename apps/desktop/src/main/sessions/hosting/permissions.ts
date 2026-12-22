import type { StagePolicyDecision } from '@/types/hosting'

// The per-session permission broker: every call becomes a pending request, settled by
// an operator answer or by the SDK's own AbortSignal, never by a timer of its own.
import { isRecord } from '@/utils/guards'
import type { AskQuestion, CardAnswerResult, PicksAnswerResult, PendingInteraction, QuestionAnswerResult, PlanAnswerResult, PlanDecision } from '@/utils/hosting/controls'
import { CARD_DECISIONS, CARD_KINDS, validateCardInput, type CardDecision, type FlowCard } from '@/utils/flow/cards'
import type { CardApproval } from '@/types/flow'
import type { PendingPermission, PermissionDecision, SessionPermissionAnswerResult } from '@/types/hosting'
import { narrowSessionGrant } from '@/main/sessions/hosting/grant'
import type { FlowCardTool } from '@/main/sessions/hosting/flow-policy'
import { answersMatch, cardDenyResult, isApprovalInteraction, narrowInteraction, picksResult, planApproveResult, planKeepResult, questionResult } from '@/main/sessions/hosting/interactions'
import type { CanUseTool, PermissionResult, PermissionUpdate } from '@/main/platform/sdk'

export const DEFAULT_DENY_MESSAGE = 'The operator denied this tool call.'

interface CreatePermissionBrokerParams {
  readonly now: () => number
  readonly onChange: () => void
  // Fired after a plan is approved into a mode, so the controls snapshot reflects it without a second SDK call.
  readonly onPlanApproved?: (mode: 'default' | 'acceptEdits') => void
  /** Fired once when the operator approves a card, after the call is allowed. The only place a flow's write gate is opened. */
  readonly onCardApproved?: (approval: CardApproval) => void
  /** The card tools by full tool name, so a call to one is narrowed to its card. */
  readonly cards?: Readonly<Record<string, FlowCardTool>>
  /** Set only for a stage session. Evaluated before the SDK's own suggestions: `deny` and `allow` resolve immediately and create no pending entry; `ask` creates the normal entry with `protectedPath` set, forcing `sessionGrant: null` so "allow for this session" is never offered on a protected edit. */
  readonly policy?: (toolName: string, input: Readonly<Record<string, unknown>>, explained: (path: string) => boolean) => StagePolicyDecision
  /** Fired once per `policy`-denied call, never for a protected-path or interaction `ask`, nor for an explain-first denial (`ledger: false`) —`main/dispatch/stage/launcher.ts`'s own seam into the denial ledger. */
  readonly onDeny?: (toolName: string, input: Readonly<Record<string, unknown>>) => void
}

function cardOf(interaction: PendingInteraction | null): FlowCard | null {
  return interaction !== null && (CARD_KINDS as readonly string[]).includes(interaction.kind) ? (interaction as FlowCard) : null
}

export type AskOutcome = { readonly kind: 'answered'; readonly answers: Readonly<Record<string, string>> } | { readonly kind: 'denied'; readonly message: string }

interface PermissionBroker {
  /** Typed `Promise<PermissionResult>`, never `| null` — the SDK treats `null` as "already answered" and hangs. */
  readonly canUseTool: CanUseTool
  pending(): readonly PendingPermission[]
  answer(permissionId: string, decision: PermissionDecision, message: string | null): SessionPermissionAnswerResult
  answerQuestion(permissionId: string, answers: Readonly<Record<string, string>>): QuestionAnswerResult
  answerPlan(permissionId: string, decision: PlanDecision): PlanAnswerResult
  answerPicks(permissionId: string, picked: readonly string[]): PicksAnswerResult
  answerCard(permissionId: string, decision: CardDecision): CardAnswerResult
  /** Opens a question entry for an in-process tool; never resolves `null` and never times out. */
  ask(params: { readonly toolName: string; readonly questions: readonly AskQuestion[]; readonly signal: AbortSignal | null }): Promise<AskOutcome>
  /** Records why the agent wants to edit `path` (worktree-relative); the next protected edit pause of that path consumes it. */
  explain(path: string, reason: string): void
  cancelAsks(): void
  cancelAll(): void
}

interface Entry {
  readonly ask?: true
  readonly pending: PendingPermission
  readonly toolUseID: string
  readonly input: Readonly<Record<string, unknown>>
  readonly grantUpdates: readonly PermissionUpdate[] | null
  readonly resolve: (result: PermissionResult) => void
}

export function createPermissionBroker(params: CreatePermissionBrokerParams): PermissionBroker {
  const entries = new Map<string, Entry>()
  const reasons = new Map<string, string>()

  function explain(path: string, reason: string): void {
    reasons.set(path, reason)
  }

  function pending(): readonly PendingPermission[] {
    return [...entries.values()].map((entry) => entry.pending).sort((a, b) => a.requestedAt.localeCompare(b.requestedAt))
  }

  function settle(permissionId: string, result: PermissionResult): void {
    const entry = entries.get(permissionId)
    if (!entry) return
    entries.delete(permissionId)
    entry.resolve(result)
    params.onChange()
  }

  const canUseTool: CanUseTool = (toolName, input, options) =>
    new Promise<PermissionResult>((resolve) => {
      const permissionId = globalThis.crypto.randomUUID()

      if (options.signal.aborted) {
        resolve({ behavior: 'deny', message: DEFAULT_DENY_MESSAGE, toolUseID: options.toolUseID })
        return
      }

      const decision = params.policy?.(toolName, input, (path) => reasons.has(path)) ?? null
      if (decision?.kind === 'deny') {
        if (decision.ledger !== false) params.onDeny?.(toolName, input)
        resolve({ behavior: 'deny', message: decision.message, toolUseID: options.toolUseID })
        return
      }

      if (decision?.kind === 'allow') {
        resolve({ behavior: 'allow', updatedInput: input, toolUseID: options.toolUseID })
        return
      }

      const open = (interaction: PendingInteraction | null): void => {
        const grant = narrowSessionGrant(options.suggestions)
        const protectedPath = decision?.kind === 'ask' ? decision.protectedPath : null
        const agentReason = protectedPath !== null ? (reasons.get(protectedPath) ?? null) : null
        if (protectedPath !== null) reasons.delete(protectedPath)
        const entry: Entry = {
          pending: {
            permissionId,
            toolName,
            input,
            title: options.title ?? null,
            displayName: options.displayName ?? null,
            description: options.description ?? null,
            decisionReason: options.decisionReason ?? null,
            blockedPath: options.blockedPath ?? null,
            protectedPath,
            agentReason,
            agentId: options.agentID ?? null,
            requestedAt: new Date(params.now()).toISOString(),
            sessionGrant: protectedPath !== null ? null : (grant?.summary ?? null),
            interaction,
          },
          toolUseID: options.toolUseID,
          input,
          grantUpdates: protectedPath !== null ? null : (grant?.updates ?? null),
          resolve,
        }
        entries.set(permissionId, entry)

        options.signal.addEventListener(
          'abort',
          () => settle(permissionId, { behavior: 'deny', message: DEFAULT_DENY_MESSAGE, toolUseID: options.toolUseID }),
          { once: true },
        )

        params.onChange()
      }

      const card = decision?.kind === 'ask' ? params.cards?.[toolName] : undefined
      if (card?.prepare === undefined) {
        open(narrowInteraction(toolName, input, params.cards))
        return
      }
      const validated = validateCardInput(card.kind, input)
      const prepared = validated.ok ? card.prepare(validated.input, options.signal) : Promise.resolve({ ok: false, message: validated.problems } as const)
      const cancelled = (): void => resolve({ behavior: 'deny', message: DEFAULT_DENY_MESSAGE, toolUseID: options.toolUseID })
      options.signal.addEventListener('abort', cancelled, { once: true })
      void prepared.then(
        (result) => {
          options.signal.removeEventListener('abort', cancelled)
          if (options.signal.aborted) cancelled()
          else if (result.ok && result.allowed === true) resolve({ behavior: 'allow', updatedInput: input, toolUseID: options.toolUseID })
          else if (result.ok) open(result.card)
          else resolve({ behavior: 'deny', message: result.message, toolUseID: options.toolUseID })
        },
        () => {
          options.signal.removeEventListener('abort', cancelled)
          cancelled()
        },
      )
    })

  function answer(permissionId: string, decision: PermissionDecision, message: string | null): SessionPermissionAnswerResult {
    const entry = entries.get(permissionId)
    if (!entry) return { ok: false, kind: 'unknown-permission' }

    if (decision === 'deny') {
      settle(permissionId, { behavior: 'deny', message: message ?? DEFAULT_DENY_MESSAGE, toolUseID: entry.toolUseID })
      return { ok: true }
    }

    if (entry.pending.interaction !== null && !(decision === 'allow-once' && isApprovalInteraction(entry.pending.interaction))) return { ok: false, kind: 'interaction-prompt' }

    if (decision === 'allow-session') {
      if (entry.grantUpdates === null) return { ok: false, kind: 'no-session-grant' }
      settle(permissionId, { behavior: 'allow', updatedInput: entry.pending.input, updatedPermissions: [...entry.grantUpdates], toolUseID: entry.toolUseID })
      return { ok: true }
    }

    // 'allow-once'
    settle(permissionId, { behavior: 'allow', updatedInput: entry.pending.input, toolUseID: entry.toolUseID })
    return { ok: true }
  }

  function answerQuestion(permissionId: string, answers: Readonly<Record<string, string>>): QuestionAnswerResult {
    const entry = entries.get(permissionId)
    if (!entry) return { ok: false, kind: 'unknown-permission' }
    const interaction = entry.pending.interaction
    if (interaction === null || interaction.kind !== 'question') return { ok: false, kind: 'not-a-question' }
    if (!answersMatch(interaction, answers)) return { ok: false, kind: 'answers-mismatch' }
    settle(permissionId, questionResult(entry.input, answers, entry.toolUseID))
    return { ok: true }
  }

  function answerPlan(permissionId: string, decision: PlanDecision): PlanAnswerResult {
    const entry = entries.get(permissionId)
    if (!entry) return { ok: false, kind: 'unknown-permission' }
    const interaction = entry.pending.interaction
    if (interaction === null || interaction.kind !== 'plan') return { ok: false, kind: 'not-a-plan' }
    if (decision.kind === 'approve') {
      settle(permissionId, planApproveResult(entry.input, decision.mode, entry.toolUseID))
      params.onPlanApproved?.(decision.mode)
    } else {
      settle(permissionId, planKeepResult(decision.feedback, entry.toolUseID))
    }
    return { ok: true }
  }

  function answerPicks(permissionId: string, picked: readonly string[]): PicksAnswerResult {
    const entry = entries.get(permissionId)
    if (!entry) return { ok: false, kind: 'unknown-permission' }
    const interaction = entry.pending.interaction
    if (interaction === null || interaction.kind !== 'wrap-up') return { ok: false, kind: 'not-a-wrap-up' }
    const ids = new Set(interaction.input.findings.map((item) => item.id))
    if (new Set(picked).size !== picked.length || !picked.every((id) => ids.has(id))) return { ok: false, kind: 'picks-mismatch' }
    settle(permissionId, picksResult(entry.input, picked, entry.toolUseID))
    return { ok: true }
  }

  function ask({ toolName, questions, signal }: { readonly toolName: string; readonly questions: readonly AskQuestion[]; readonly signal: AbortSignal | null }): Promise<AskOutcome> {
    return new Promise<AskOutcome>((resolve) => {
      if (signal?.aborted === true) {
        resolve({ kind: 'denied', message: DEFAULT_DENY_MESSAGE })
        return
      }
      const permissionId = globalThis.crypto.randomUUID()
      const input = { questions }
      const answers = (result: PermissionResult): AskOutcome => {
        if (result.behavior === 'allow' && result.updatedInput !== undefined && isRecord(result.updatedInput['answers'])) {
          return { kind: 'answered', answers: result.updatedInput['answers'] as Readonly<Record<string, string>> }
        }
        return { kind: 'denied', message: result.behavior === 'deny' ? result.message : DEFAULT_DENY_MESSAGE }
      }
      entries.set(permissionId, {
        ask: true,
        pending: {
          permissionId,
          toolName,
          input,
          title: null,
          displayName: null,
          description: null,
          decisionReason: null,
          blockedPath: null,
          protectedPath: null,
          agentReason: null,
          agentId: null,
          requestedAt: new Date(params.now()).toISOString(),
          sessionGrant: null,
          interaction: { kind: 'question', questions },
        },
        toolUseID: permissionId,
        input,
        grantUpdates: null,
        resolve: (result) => resolve(answers(result)),
      })
      signal?.addEventListener('abort', () => settle(permissionId, { behavior: 'deny', message: DEFAULT_DENY_MESSAGE, toolUseID: permissionId }), { once: true })
      params.onChange()
    })
  }

  function cancelAsks(): void {
    for (const [permissionId, entry] of [...entries]) {
      if (entry.ask === true) settle(permissionId, { behavior: 'deny', message: DEFAULT_DENY_MESSAGE, toolUseID: entry.toolUseID })
    }
  }

  function answerCard(permissionId: string, decision: CardDecision): CardAnswerResult {
    const entry = entries.get(permissionId)
    if (!entry) return { ok: false, kind: 'unknown-permission' }
    const card = cardOf(entry.pending.interaction)
    if (card === null) return { ok: false, kind: 'not-a-card' }
    if (!CARD_DECISIONS[card.kind].includes(decision.kind)) return { ok: false, kind: 'decision-not-allowed' }
    const allow = (overruled: boolean): void => {
      settle(permissionId, { behavior: 'allow', updatedInput: entry.input, toolUseID: entry.toolUseID })
      params.onCardApproved?.({ card, overruled })
    }
    if (decision.kind === 'approve') allow(false)
    else if (decision.kind === 'publish' && card.kind === 'release-notes') {
      settle(permissionId, { behavior: 'allow', updatedInput: { ...entry.input, notes: decision.notes }, toolUseID: entry.toolUseID })
      params.onCardApproved?.({ card: { kind: 'release-notes', input: { ...card.input, notes: decision.notes } }, overruled: false })
    } else if (decision.kind === 'publish') return { ok: false, kind: 'decision-not-allowed' }
    else if (decision.kind === 'overrule' && card.kind === 'build' && card.input.major) allow(true)
    else settle(permissionId, cardDenyResult(card, decision, entry.toolUseID))
    return { ok: true }
  }

  function cancelAll(): void {
    reasons.clear()
    for (const [permissionId, entry] of [...entries]) {
      settle(permissionId, { behavior: 'deny', message: DEFAULT_DENY_MESSAGE, toolUseID: entry.toolUseID })
    }
  }

  return { canUseTool, pending, answer, answerQuestion, answerPlan, answerPicks, answerCard, ask, explain, cancelAsks, cancelAll }
}
