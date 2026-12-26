import { describe, expect, it } from 'vitest'
import { CARD_DECISIONS, CARD_KINDS, invalidCardMessage, parseCard } from '@/utils/flow/cards'

describe('plan-review card', () => {
  it('is registered with approve, keep-editing and replan', () => {
    expect(CARD_KINDS).toContain('plan-review')
    expect(CARD_DECISIONS['plan-review']).toEqual(['approve', 'keep-editing', 'replan'])
  })

  it('parses a plan, trimmed', () => {
    expect(parseCard('plan-review', { plan: '  ## Overview  ' })).toEqual({ ok: true, card: { kind: 'plan-review', input: { plan: '## Overview' } } })
  })

  it.each([
    ['a whitespace-only plan', { plan: '   ' }],
    ['a missing plan', {}],
  ])('refuses %s, naming the plan', (_name, input) => {
    expect(parseCard('plan-review', input)).toMatchObject({ ok: false, problems: expect.stringContaining('plan') as string })
  })
})

describe('invalidCardMessage', () => {
  it('names the tool twice and carries the problems', () => {
    expect(invalidCardMessage('present_plan', 'plan: too short')).toBe('The present_plan input is invalid: plan: too short. Fix it and call present_plan again.')
  })
})
