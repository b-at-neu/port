// Pure classification of a stage session's final state into a StageOutcome — the hand-back contract's own decision logic, no I/O.
import type { SessionEnd, SessionPhase, SessionRateLimit } from '@/types/hosting'
import type { RecordedHandback, SessionResult, StageOutcome } from '@/types/stage-session'
import type { SessionUsage } from '@/utils/hosting/usage'

export interface ClassifyHandbackParams {
  readonly lastResult: SessionResult | null
  readonly end: SessionEnd | null
  readonly rateLimit: SessionRateLimit | null
  readonly usage: SessionUsage | null
  readonly phase: SessionPhase
  readonly operatorJoinedAt: string | null
  /** What the agent recorded through its `port` tools — the only hand-back channel. */
  readonly recorded: RecordedHandback | null
}

const TRANSIENT_NETWORK = /EAI_AGAIN|ENOTFOUND|ECONNRESET|ECONNREFUSED|ETIMEDOUT|socket hang up|fetch failed|Can't reach the API server/i

/** What a settle that threw reports as its detail, ahead of the error's own message. */
export const SETTLE_FAILED_DETAIL = 'hand-back settle failed'

/** Whether an error text names a network failure a later attempt can clear. */
export function isTransientNetworkFailure(text: string | null | undefined): boolean {
  return TRANSIENT_NETWORK.test(text ?? '')
}

/** `null` means still working — no outcome has been reached yet. */
export function classifyHandback(params: ClassifyHandbackParams): StageOutcome | null {
  const costUsd = params.usage?.costUsd ?? null
  const operatorJoined = params.operatorJoinedAt !== null

  if (params.phase !== 'ended' && params.lastResult === null) return null

  if (params.lastResult !== null && params.lastResult.isError) {
    if (params.rateLimit?.status === 'rejected') {
      return { kind: 'usage-limit', detail: null, costUsd, resetsAt: params.rateLimit.resetsAt, worktree: 'kept', operatorJoined, handback: null }
    }
    const firstLine = params.lastResult.text?.split('\n')[0] ?? null
    const detail = firstLine === null ? params.lastResult.subtype : `${params.lastResult.subtype}: ${firstLine}`
    if (isTransientNetworkFailure(firstLine)) return { kind: 'interrupted', detail, costUsd, resetsAt: null, worktree: 'kept', operatorJoined, handback: null }
    return { kind: 'error', detail, costUsd, resetsAt: null, worktree: 'kept', operatorJoined, handback: null }
  }

  if (params.lastResult !== null && params.recorded !== null) {
    const { recorded } = params
    if (recorded.kind === 'blocked') {
      const detail = `BLOCKED: ${recorded.reason}${recorded.command === null ? '' : ` — \`${recorded.command}\``}`
      return { kind: 'blocked', detail, costUsd, resetsAt: null, worktree: 'kept', operatorJoined, handback: null }
    }
    return { kind: 'completed', detail: null, costUsd, resetsAt: null, worktree: 'removed', operatorJoined, handback: { token: recorded.token, arg: recorded.arg } }
  }

  if (params.lastResult !== null) {
    return { kind: 'completed', detail: null, costUsd, resetsAt: null, worktree: 'removed', operatorJoined, handback: null }
  }

  // phase === 'ended' with no lastResult at all.
  return { kind: 'interrupted', detail: params.end?.reason ?? null, costUsd, resetsAt: null, worktree: 'kept', operatorJoined, handback: null }
}

export type MissingHandbackStep = 'settle' | 'nudge' | 'wait' | 'give-up'

/** Agent-facing text sent once into a session that ended its turn without calling a hand-back tool. */
export const HANDBACK_NUDGE_PROMPT =
  'You ended your turn without handing back. Call the `handback` tool with your stage\'s token — or `ask_human` if you need an answer, or `report_blocked` if something blocks you — then end your turn.'

/** What to do about a bare completion: a hand-back or any other outcome settles; otherwise nudge once, then give up. */
export function missingHandbackStep(params: { readonly outcome: StageOutcome; readonly phase: SessionPhase; readonly nudged: boolean }): MissingHandbackStep {
  const { outcome, phase, nudged } = params
  if (outcome.kind !== 'completed' || outcome.handback !== null) return 'settle'
  if (nudged || phase === 'ended' || phase === 'closing') return 'give-up'
  if (phase === 'ready') return 'nudge'
  return 'wait'
}
