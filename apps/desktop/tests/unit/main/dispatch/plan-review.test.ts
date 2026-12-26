import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPlanReview, type PlanReviewContext } from '@/main/dispatch/plan-review'

const apply = vi.hoisted(() => ({ liveTicketOf: vi.fn(), writeMove: vi.fn() }))
vi.mock('@/main/pipeline/operator/apply', () => apply)
vi.mock('@/main/dispatch/context', () => ({ requestRead: vi.fn() }))
vi.mock('@/main/repos', () => ({ readyOf: () => ({ ok: true, entry: { path: '/repo', config: { owner: 'o', name: 'n', repo: 'o/n', models: { plan: 'opus', planLight: 'sonnet' } } } }) }))
const applied = vi.hoisted(() => ({ applyStageTransition: vi.fn() }))
vi.mock('@/main/pipeline/operator/stage', () => ({ ...applied, refusalOf: () => ({ kind: 'refused', reason: 'moved', detail: null }) }))

const MOVED = { kind: 'applied', labels: { kind: 'applied' } }
const waitingTicket = { stage: 'plan', status: { kind: 'waiting-on-you', gate: 'plan-approval' }, autoPlan: true }

function context(overrides: { postPlanBody?: () => unknown; model?: string } = {}) {
  const postPlanBody = vi.fn<(input: unknown) => unknown>(overrides.postPlanBody ?? (() => Promise.resolve(MOVED)))
  const postComment = vi.fn<(input: unknown) => unknown>(() => Promise.resolve(MOVED))
  const ctx = {
    paths: { userData: '/u', temp: '/t' },
    repos: { list: () => Promise.resolve([]) },
    stores: { runs: { records: () => [{ runId: 'r1', number: 7 }], runsOf: () => [{ id: 'r1', model: overrides.model ?? 'opus' }], plan: vi.fn() } },
    live: { watcher: { refresh: vi.fn() } },
    tracker: { readGatePreflight: () => Promise.resolve({ ok: true, viewer: 'me', item: { assignees: ['me'] } }), postPlanBody, postComment },
  } as unknown as PlanReviewContext
  return { review: createPlanReview(ctx), postPlanBody, postComment }
}

beforeEach(() => {
  apply.liveTicketOf.mockReset().mockReturnValue(waitingTicket)
  apply.writeMove.mockReset().mockResolvedValue(MOVED)
  applied.applyStageTransition.mockReset().mockResolvedValue(MOVED)
})

describe('presentPlan', () => {
  it('reports autoPlan when the ticket carries auto plan', async () => {
    const { review } = context()
    expect(await review.presentPlan('repo' as never, 'r1', 'the plan')).toEqual({ ok: true, autoPlan: true })
  })

  it('omits autoPlan when auto plan is off for the ticket', async () => {
    apply.liveTicketOf.mockReturnValue({ ...waitingTicket, autoPlan: false })
    const { review } = context()
    expect(await review.presentPlan('repo' as never, 'r1', 'the plan')).toEqual({ ok: true })
  })

  it('fails without reporting autoPlan when the transition fails', async () => {
    applied.applyStageTransition.mockResolvedValue({ kind: 'precondition-failed', reason: 'moved', detail: null })
    const { review } = context()
    expect((await review.presentPlan('repo' as never, 'r1', 'the plan')).ok).toBe(false)
  })
})

describe('replanPlan', () => {
  const onLightModel = { ...waitingTicket, replan: null }

  it.each([
    { name: 'a light-model plan', ticket: onLightModel, model: 'sonnet', offered: true },
    { name: 'a plan already on the plan model', ticket: onLightModel, model: 'opus', offered: false },
    { name: 'a ticket already replanned', ticket: { ...onLightModel,replan: { by: 'agent', reason: 'big', at: '2026-01-01T00:00:00Z' } }, model: 'sonnet', offered: false },
  ])('offers and accepts a replan for $name: $offered', async ({ ticket, model, offered }) => {
    apply.liveTicketOf.mockReturnValue({ ...ticket, autoPlan: false })
    const { review, postPlanBody } = context({ model })

    expect(await review.presentPlan('repo' as never, 'r1', 'the plan')).toEqual(offered ? { ok: true, replanModel: 'opus' } : { ok: true })
    expect((await review.replanPlan('repo' as never, 'r1', 'too big')).ok).toBe(offered)
    expect(postPlanBody).not.toHaveBeenCalled()
  })

  it('refuses once the ticket has left plan approval', async () => {
    apply.liveTicketOf.mockReturnValue({ ...onLightModel, stage: 'implement' })
    const { review } = context({ model: 'sonnet' })

    expect(await review.replanPlan('repo' as never, 'r1', 'too big')).toEqual({ ok: false, message: 'the ticket is no longer waiting on plan approval' })
    expect(applied.applyStageTransition).not.toHaveBeenCalled()
  })
})

describe('approvePlan', () => {
  it('posts the plan body before moving the ticket on', async () => {
    const { review, postPlanBody } = context()

    expect(await review.approvePlan('repo' as never, 'r1', 'the plan', 'operator')).toEqual({ ok: true })

    const posted = postPlanBody.mock.calls[0]?.[0] as { request: { body: string; number: number } }
    expect(posted.request).toMatchObject({ body: 'the plan', number: 7 })
    expect(postPlanBody.mock.invocationCallOrder[0]).toBeLessThan(apply.writeMove.mock.invocationCallOrder[0] ?? 0)
    expect(apply.writeMove).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'approve-plan', actor: 'me' }))
  })

  it('records an automatic approval with no actor', async () => {
    const { review } = context()

    await review.approvePlan('repo' as never, 'r1', 'the plan', 'auto')

    expect(apply.writeMove).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'auto-approve-plan', actor: null }))
  })

  it('moves nothing when the body cannot be posted', async () => {
    const { review } = context({ postPlanBody: () => Promise.resolve({ kind: 'refused', reason: 'stale' }) })

    expect((await review.approvePlan('repo' as never, 'r1', 'the plan', 'operator')).ok).toBe(false)
    expect(apply.writeMove).not.toHaveBeenCalled()
  })

  it('posts nothing when the ticket has moved', async () => {
    apply.liveTicketOf.mockReturnValue({ ...waitingTicket, stage: 'implement' })
    const { review, postPlanBody } = context()

    expect((await review.approvePlan('repo' as never, 'r1', 'the plan', 'operator')).ok).toBe(false)
    expect(postPlanBody).not.toHaveBeenCalled()
  })

  it('refuses an automatic approval when auto plan is off', async () => {
    apply.liveTicketOf.mockReturnValue({ ...waitingTicket, autoPlan: false })
    const { review, postPlanBody } = context()

    expect((await review.approvePlan('repo' as never, 'r1', 'the plan', 'auto')).ok).toBe(false)
    expect(postPlanBody).not.toHaveBeenCalled()
  })

  it('posts a plan-approved comment naming the viewer after a manual approval', async () => {
    const { review, postComment } = context()

    await review.approvePlan('repo' as never, 'r1', 'the plan', 'operator')

    expect(postComment).toHaveBeenCalledOnce()
    const req = (postComment.mock.calls[0]?.[0] as { request: { body: string; kind: string; number: number } }).request
    expect(req.kind).toBe('issue')
    expect(req.number).toBe(7)
    expect(req.body).toBe('## Plan approved\nApproved by @me in port.')
  })

  it('posts no plan-approved comment for an automatic approval', async () => {
    const { review, postComment } = context()

    await review.approvePlan('repo' as never, 'r1', 'the plan', 'auto')

    expect(postComment).not.toHaveBeenCalled()
  })

  it('posts the plan body for a stranded queued-implement ticket and returns ok without moving', async () => {
    apply.liveTicketOf.mockReturnValue({ stage: 'implement', status: { kind: 'queued', reason: 'new', since: '2026-01-01T00:00:00Z' }, autoPlan: true })
    const { review, postPlanBody } = context()

    expect(await review.approvePlan('repo' as never, 'r1', 'the plan', 'auto')).toEqual({ ok: true })
    expect(postPlanBody).toHaveBeenCalledOnce()
    expect(apply.writeMove).not.toHaveBeenCalled()
  })

  it('fails the recovery path when the body cannot be posted for a stranded ticket', async () => {
    apply.liveTicketOf.mockReturnValue({ stage: 'implement', status: { kind: 'queued', reason: 'new', since: '2026-01-01T00:00:00Z' }, autoPlan: true })
    const { review } = context({ postPlanBody: () => Promise.resolve({ kind: 'refused', reason: 'stale' }) })

    expect((await review.approvePlan('repo' as never, 'r1', 'the plan', 'auto')).ok).toBe(false)
    expect(apply.writeMove).not.toHaveBeenCalled()
  })
})
