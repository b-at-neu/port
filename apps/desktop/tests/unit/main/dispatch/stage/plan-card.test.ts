import { describe, expect, it, vi } from 'vitest'
import { createPlanCards, PLAN_FILE_MISSING_MESSAGE } from '@/main/dispatch/stage/plan-card'
import type { StageLaunchContext } from '@/main/dispatch/context'
import type { SessionKey } from '@/types/hosting'
import type { RepoId } from '@/utils/repos'

const REPO = 'repo-a' as RepoId
const KEY = 'hosted-1' as SessionKey
const PLAN_BODY = '## Overview\n\nDo the thing.'

function makeCtx(overrides: { presentPlan?: () => unknown; approvePlan?: () => unknown } = {}) {
  const presentPlan = vi.fn<() => unknown>(overrides.presentPlan ?? (() => Promise.resolve({ ok: true, autoPlan: false })))
  const approvePlan = vi.fn<() => unknown>(overrides.approvePlan ?? (() => Promise.resolve({ ok: true })))
  const pendingCardOf = vi.fn(() => 'perm-1')
  const answerCard = vi.fn(() => ({ ok: true }))
  const ctx = {
    fs: { readText: (path: string) => Promise.resolve(path.endsWith('.md') ? { ok: true, value: PLAN_BODY } : { ok: false, kind: 'not-found', message: 'missing' }) },
    live: {
      hostedStore: { pendingCardOf, answerCard },
      dispatcher: { presentPlan, approvePlan, reopenPlan: vi.fn(() => Promise.resolve({ ok: true })) },
    },
  } as unknown as StageLaunchContext
  return { ctx, presentPlan, approvePlan, pendingCardOf, answerCard }
}

function heldMap(runId = 'run-1', agent: 'plan' | 'impl' = 'plan'): ReadonlyMap<SessionKey, { repoId: RepoId; runId: string; agent: typeof agent; number: number }> {
  return new Map([[KEY, { repoId: REPO, runId, agent, number: 7 }]])
}

describe('presentHook', () => {
  it('returns allowed:true and calls finish when presentPlan reports autoPlan and approvePlan succeeds', async () => {
    const { ctx, presentPlan, approvePlan } = makeCtx({ presentPlan: () => Promise.resolve({ ok: true, autoPlan: true }) })
    const finish = vi.fn(() => Promise.resolve())
    const cards = createPlanCards(ctx, heldMap(), finish)
    const hook = cards.presentHook({ repoId: REPO, runId: 'run-1', number: 7, worktree: '/wt' })

    const result = await hook()

    expect(result).toEqual({ ok: true, allowed: true })
    expect(presentPlan).toHaveBeenCalledWith(REPO, 'run-1', PLAN_BODY)
    expect(approvePlan).toHaveBeenCalledWith(REPO, 'run-1', PLAN_BODY, 'auto')
    // finish is scheduled async; allow the microtask queue to drain
    await Promise.resolve()
    expect(finish).toHaveBeenCalledWith(KEY)
  })

  it('returns a plain ok result (no allowed) when autoPlan is off', async () => {
    const { ctx } = makeCtx({ presentPlan: () => Promise.resolve({ ok: true, autoPlan: false }) })
    const finish = vi.fn(() => Promise.resolve())
    const cards = createPlanCards(ctx, heldMap(), finish)

    const result = await cards.presentHook({ repoId: REPO, runId: 'run-1', number: 7, worktree: '/wt' })()

    expect(result).toMatchObject({ ok: true })
    expect(finish).not.toHaveBeenCalled()
  })

  it('falls back to opening the card when approvePlan is refused', async () => {
    const { ctx } = makeCtx({
      presentPlan: () => Promise.resolve({ ok: true, autoPlan: true }),
      approvePlan: () => Promise.resolve({ ok: false, message: 'refused' }),
    })
    const finish = vi.fn(() => Promise.resolve())
    const cards = createPlanCards(ctx, heldMap(), finish)

    const result = await cards.presentHook({ repoId: REPO, runId: 'run-1', number: 7, worktree: '/wt' })()

    expect(result).toMatchObject({ ok: true })
    expect(result).not.toHaveProperty('allowed')
    expect(finish).not.toHaveBeenCalled()
  })

  it('falls back to the card when no session key matches the run', async () => {
    const { ctx } = makeCtx({ presentPlan: () => Promise.resolve({ ok: true, autoPlan: true }) })
    const finish = vi.fn(() => Promise.resolve())
    // held map has a different runId
    const cards = createPlanCards(ctx, heldMap('other-run'), finish)

    const result = await cards.presentHook({ repoId: REPO, runId: 'run-1', number: 7, worktree: '/wt' })()

    expect(result).toMatchObject({ ok: true })
    expect(result).not.toHaveProperty('allowed')
    expect(finish).not.toHaveBeenCalled()
  })

  it('denies the call when the plan file is missing', async () => {
    const { ctx } = makeCtx()
    const ctx2 = { ...ctx, fs: { readText: () => Promise.resolve({ ok: false, kind: 'not-found', message: 'missing' }) } } as unknown as StageLaunchContext
    const cards = createPlanCards(ctx2, heldMap(), vi.fn())

    const result = await cards.presentHook({ repoId: REPO, runId: 'run-1', number: 7, worktree: '/wt' })()

    expect(result).toMatchObject({ ok: false, message: PLAN_FILE_MISSING_MESSAGE(7) })
  })
})

describe('holdsPlanSession', () => {
  it('returns true when a live plan session holds the ticket', () => {
    const { ctx } = makeCtx()
    const cards = createPlanCards(ctx, heldMap(), vi.fn())
    expect(cards.holdsPlanSession(REPO, 7)).toBe(true)
  })

  it('returns false when no plan session matches', () => {
    const { ctx } = makeCtx()
    const cards = createPlanCards(ctx, heldMap(), vi.fn())
    expect(cards.holdsPlanSession(REPO, 99)).toBe(false)
  })

  it('returns false when the held session is not a plan agent', () => {
    const { ctx } = makeCtx()
    const cards = createPlanCards(ctx, heldMap('run-1', 'impl'), vi.fn())
    expect(cards.holdsPlanSession(REPO, 7)).toBe(false)
  })

  it('returns false when the repoId does not match', () => {
    const { ctx } = makeCtx()
    const cards = createPlanCards(ctx, heldMap(), vi.fn())
    expect(cards.holdsPlanSession('other-repo' as RepoId, 7)).toBe(false)
  })
})
