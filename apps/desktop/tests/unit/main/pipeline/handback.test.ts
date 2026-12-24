import { describe, expect, it } from 'vitest'
import { checksDirtyTree, classifyHandback, DIRTY_HANDBACK_PROMPT_CAP, dirtyHandbackPrompt, handbackNudgePromptOf, isTransientNetworkFailure, missingHandbackStep } from '@/main/pipeline/handback'
import type { ClassifyHandbackParams } from '@/main/pipeline/handback'
import type { SessionPhase } from '@/types/hosting'
import type { StageOutcome } from '@/types/stage-session'

const BASE: ClassifyHandbackParams = { lastResult: null, end: null, rateLimit: null, usage: null, phase: 'streaming', operatorJoinedAt: null, recorded: null }

describe('classifyHandback — operator-stopped result', () => {
  const stopped = { subtype: 'error_during_execution', isError: true, text: 'interrupted', at: 'now', stoppedByOperator: true as const }

  it('returns null while the session is still alive', () => {
    expect(classifyHandback({ ...BASE, lastResult: stopped, phase: 'ready' })).toBeNull()
  })

  it('returns interrupted once the session has ended', () => {
    const result = classifyHandback({ ...BASE, lastResult: stopped, phase: 'ended', end: { reason: 'closed', exitCode: null, signal: null, message: null, diagnosis: null } })
    expect(result).toMatchObject({ kind: 'interrupted', detail: 'closed', worktree: 'kept', handback: null })
  })

  it('does not fall through to the usage-limit branch even with a rejected rate limit', () => {
    const result = classifyHandback({ ...BASE, lastResult: stopped, phase: 'ready', rateLimit: { status: 'rejected', window: 'five-hour', resetsAt: '2026-01-01T15:00:00Z', observedAt: 'now' } })
    expect(result).toBeNull()
  })

  it('a non-stopped error still classifies as error', () => {
    const nonStopped = { subtype: 'error_during_execution', isError: true, text: 'some error', at: 'now' }
    expect(classifyHandback({ ...BASE, lastResult: nonStopped, phase: 'ready' })).toMatchObject({ kind: 'error' })
  })
})

describe('classifyHandback recorded', () => {
  const ok = { subtype: 'success', isError: false, text: 'nothing to see', at: 'now' }
  const done = { kind: 'handback', token: 'pr-opened', arg: '#8', runId: 'r', at: 1 } as const

  it.each([
    ['a handback', { lastResult: ok, recorded: done }, { kind: 'completed', handback: { token: 'pr-opened', arg: '#8' } }],
    ['a blocked without a command', { lastResult: ok, recorded: { kind: 'blocked', reason: 'no access', command: null, runId: 'r', at: 1 } }, { kind: 'blocked', detail: 'BLOCKED: no access' }],
    ['a blocked with a command', { lastResult: ok, recorded: { kind: 'blocked', reason: 'denied', command: 'gh x', runId: 'r', at: 1 } }, { kind: 'blocked', detail: 'BLOCKED: denied — `gh x`' }],
    ['an error result', { lastResult: { ...ok, subtype: 'error_max_turns', isError: true }, recorded: done }, { kind: 'error' }],
    ['an end with no result', { lastResult: null, phase: 'ended', recorded: done }, { kind: 'interrupted' }],
  ] as const)('%s', (_name, params, expected) => {
    expect(classifyHandback({ ...BASE, ...params })).toMatchObject(expected)
  })
})

describe('classifyHandback', () => {
  it('returns null while still working — not ended, no result yet', () => {
    expect(classifyHandback(BASE)).toBeNull()
  })

  it('classifies completed with no hand-back on a success result with no recorded call', () => {
    const result = classifyHandback({ ...BASE, lastResult: { subtype: 'success', isError: false, text: 'All done, pull request opened.', at: 'now' } })
    expect(result).toEqual({ kind: 'completed', detail: null, costUsd: null, resetsAt: null, worktree: 'removed', operatorJoined: false, handback: null })
  })

  it('never reads the result text: a legacy hand-back line is a bare completion', () => {
    const result = classifyHandback({ ...BASE, lastResult: { subtype: 'success', isError: false, text: 'Opened it.\n\nHANDBACK: pr-opened #8', at: 'now' } })
    expect(result).toMatchObject({ kind: 'completed', handback: null, worktree: 'removed' })
  })

  it('classifies usage-limit on an error result with a rejected rate limit', () => {
    const result = classifyHandback({
      ...BASE,
      lastResult: { subtype: 'error_during_execution', isError: true, text: 'hit the wall', at: 'now' },
      rateLimit: { status: 'rejected', window: 'five-hour', resetsAt: '2026-01-01T15:00:00Z', observedAt: 'now' },
    })
    expect(result).toEqual({ kind: 'usage-limit', detail: null, costUsd: null, resetsAt: '2026-01-01T15:00:00Z', worktree: 'kept', operatorJoined: false, handback: null })
  })

  it('classifies error on any other error result, naming the subtype and first line', () => {
    const result = classifyHandback({ ...BASE, lastResult: { subtype: 'error_max_turns', isError: true, text: 'ran out of turns\nmore detail', at: 'now' } })
    expect(result).toEqual({ kind: 'error', detail: 'error_max_turns: ran out of turns', costUsd: null, resetsAt: null, worktree: 'kept', operatorJoined: false, handback: null })
  })

  it.each(['getaddrinfo EAI_AGAIN api.anthropic.com', "API Error: Can't reach the API server (EAI_AGAIN)", 'read ECONNRESET', 'connect ETIMEDOUT 1.2.3.4:443', 'fetch failed', 'socket hang up', 'getaddrinfo ENOTFOUND x', 'connect ECONNREFUSED 127.0.0.1:1'])(
    'classifies a network error result (%s) as interrupted, so no label is written',
    (text) => {
      const result = classifyHandback({ ...BASE, lastResult: { subtype: 'error_during_execution', isError: true, text, at: 'now' } })
      expect(result).toMatchObject({ kind: 'interrupted', handback: null, worktree: 'kept' })
      expect(isTransientNetworkFailure(result?.detail)).toBe(true)
    },
  )

  it('matches network text case-insensitively and nothing else', () => {
    expect(isTransientNetworkFailure('Fetch Failed')).toBe(true)
    expect(isTransientNetworkFailure('ran out of turns')).toBe(false)
    expect(isTransientNetworkFailure(null)).toBe(false)
  })

  it('classifies interrupted when the phase ended with no lastResult at all', () => {
    const result = classifyHandback({ ...BASE, phase: 'ended', end: { reason: 'closed', exitCode: null, signal: null, message: null, diagnosis: null } })
    expect(result).toEqual({ kind: 'interrupted', detail: 'closed', costUsd: null, resetsAt: null, worktree: 'kept', operatorJoined: false, handback: null })
  })

  it.each([
    { name: 'an error result with no text names only its subtype', params: { lastResult: { subtype: 'error_max_turns', isError: true, text: null, at: 'now' } }, expected: { kind: 'error', detail: 'error_max_turns' } },
    { name: 'a success result with no text is completed', params: { lastResult: { subtype: 'success', isError: false, text: null, at: 'now' } }, expected: { kind: 'completed', detail: null } },
    { name: 'an ended phase with no end record has no detail', params: { phase: 'ended' }, expected: { kind: 'interrupted', detail: null } },
  ] as const)('classifies $name', ({ params, expected }) => {
    expect(classifyHandback({ ...BASE, ...params })).toMatchObject(expected)
  })

  it('sets operatorJoined true when operatorJoinedAt is non-null', () => {
    const result = classifyHandback({ ...BASE, lastResult: { subtype: 'success', isError: false, text: 'done', at: 'now' }, operatorJoinedAt: '2026-01-01T00:05:00.000Z' })
    expect(result?.operatorJoined).toBe(true)
  })

  it('always reads costUsd from usage, regardless of outcome', () => {
    const result = classifyHandback({
      ...BASE,
      lastResult: { subtype: 'success', isError: false, text: 'done', at: 'now' },
      usage: { costUsd: 1.84, inputTokens: null, outputTokens: null, cacheReadTokens: null, cacheWriteTokens: null, contextTokens: null, contextWindow: null, observedAt: 'now' },
    })
    expect(result?.costUsd).toBe(1.84)
  })
})

describe('handbackNudgePromptOf', () => {
  it('sends a plan session back to present_plan, and every other agent to its hand-back', () => {
    expect(handbackNudgePromptOf('plan')).toContain('present_plan')
    expect(handbackNudgePromptOf('impl')).not.toContain('present_plan')
  })
})

describe('missingHandbackStep', () => {
  const outcome = (kind: StageOutcome['kind'], token: string | null): StageOutcome => ({ kind, detail: null, costUsd: null, resetsAt: null, worktree: 'kept', operatorJoined: false, handback: token === null ? null : { token, arg: null } })
  const bare = outcome('completed', null)

  it.each([
    ['completed with a token', outcome('completed', 'plan-written'), 'ready', false, 'settle'],
    ['blocked', outcome('blocked', null), 'ready', false, 'settle'],
    ['interrupted', outcome('interrupted', null), 'ready', false, 'settle'],
    ['bare completion, ready, not nudged', bare, 'ready', false, 'nudge'],
    ['bare completion, ready, nudged', bare, 'ready', true, 'give-up'],
    ['bare completion, ended, not nudged', bare, 'ended', false, 'give-up'],
    ['bare completion, closing, not nudged', bare, 'closing', false, 'give-up'],
    ['bare completion, streaming', bare, 'streaming', false, 'wait'],
    ['bare completion, interrupting', bare, 'interrupting', false, 'wait'],
  ] as const satisfies readonly (readonly [string, StageOutcome, SessionPhase, boolean, string])[])('%s', (_name, outcomeIn, phase, nudged, expected) => {
    expect(missingHandbackStep({ outcome: outcomeIn, phase, nudged })).toBe(expected)
  })
})

describe('checksDirtyTree', () => {
  const outcome = (kind: StageOutcome['kind'], token: string | null): StageOutcome => ({ kind, detail: null, costUsd: null, resetsAt: null, worktree: 'kept', operatorJoined: false, handback: token === null ? null : { token, arg: null } })
  const done = outcome('completed', 'pr-opened')

  it.each([
    ['impl, completed hand-back, ready', 'impl', done, 'ready', 0, true],
    ['revise, completed hand-back, ready', 'revise', done, 'ready', 1, true],
    ['at the prompt cap', 'impl', done, 'ready', DIRTY_HANDBACK_PROMPT_CAP, false],
    ['plan', 'plan', done, 'ready', 0, false],
    ['review', 'review', done, 'ready', 0, false],
    ['bare completion', 'impl', outcome('completed', null), 'ready', 0, false],
    ['blocked', 'impl', outcome('blocked', null), 'ready', 0, false],
    ['ended session', 'impl', done, 'ended', 0, false],
  ] as const)('%s', (_name, agent, outcomeIn, phase, prompted, expected) => {
    expect(checksDirtyTree({ agent, outcome: outcomeIn, phase, prompted })).toBe(expected)
  })
})

describe('dirtyHandbackPrompt', () => {
  it('lists the paths', () => {
    expect(dirtyHandbackPrompt(['src/a.ts', 'b.txt'])).toContain('uncommitted changes: src/a.ts, b.txt.')
  })

  it('caps the list at 20 paths and counts the rest', () => {
    const paths = Array.from({ length: 23 }, (_, i) => `f${String(i)}.ts`)
    const prompt = dirtyHandbackPrompt(paths)
    expect(prompt).toContain('f19.ts, …and 3 more.')
    expect(prompt).not.toContain('f20.ts')
  })
})
