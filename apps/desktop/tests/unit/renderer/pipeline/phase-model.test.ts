import { describe, expect, it } from 'vitest'
import type { PhaseKey } from '@/types/board'
import type { PhaseTone } from '@/types/components'
import { sessionTone } from '@/renderer/pipeline/phase-model'

describe('sessionTone', () => {
  const cases: readonly { name: string; phase: PhaseKey | null; palette: PhaseTone['palette'] }[] = [
    { name: 'a plan agent', phase: 'plan', palette: 'plan' },
    { name: 'an implement agent', phase: 'implement', palette: 'implement' },
    { name: 'a review agent', phase: 'review', palette: 'review' },
    { name: 'a revise agent', phase: 'revision', palette: 'revise' },
    { name: 'your session in merge', phase: 'merge', palette: 'done' },
    { name: 'your session no phase claims', phase: null, palette: 'refresh' },
  ]

  it.each(cases)('$name', ({ phase, palette }) => {
    expect(sessionTone({ phase })).toEqual({ palette, fill: 'active', pulse: false })
  })
})
