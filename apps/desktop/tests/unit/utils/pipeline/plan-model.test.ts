import { describe, expect, it } from 'vitest'
import { canReplan, planModelOf } from '@/utils/pipeline/plan-model'

const PLAIN = { plan: 'opus', impl: 'sonnet', review: 'haiku', revise: 'sonnet' }
const CHEAP = { ...PLAIN, planLight: 'sonnet' }
const SWITCHED = { by: 'agent' as const, reason: 'too big', at: '2026-01-01T00:00:00Z' }

describe('planModelOf', () => {
  it.each([
    ['a bug ticket', CHEAP, 'plan', ['bug'], null, 'sonnet'],
    ['a bug label in another case', CHEAP, 'plan', ['Bug'], null, 'sonnet'],
    ['another ticket', CHEAP, 'plan', ['feature'], null, 'opus'],
    ['a switched bug ticket', CHEAP, 'plan', ['bug'], SWITCHED, 'opus'],
    ['a repository without planLight', PLAIN, 'plan', ['bug'], null, 'opus'],
    ['another stage of a bug ticket', CHEAP, 'review', ['bug'], null, 'haiku'],
  ] as const)('picks the model for %s', (_name, models, agent, labels, replan, expected) => {
    expect(planModelOf({ models, agent, labels, replan })).toBe(expected)
  })
})

describe('canReplan', () => {
  it.each([
    ['a plan on the light model',CHEAP, 'sonnet', null, true],
    ['a plan on the plan model', CHEAP, 'opus', null, false],
    ['a switched ticket', CHEAP, 'sonnet', SWITCHED, false],
    ['a repository without planLight', PLAIN, 'sonnet', null, false],
    ['both keys naming one model', { ...CHEAP, plan: 'sonnet' }, 'sonnet', null, false],
  ] as const)('answers for %s', (_name, models, model, replan, expected) => {
    expect(canReplan({ models, model, replan })).toBe(expected)
  })
})
