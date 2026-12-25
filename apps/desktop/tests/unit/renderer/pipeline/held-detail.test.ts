import { describe, expect, it } from 'vitest'
import { heldDetailCopy } from '@/renderer/pipeline/copy'
import type { TickContention, TickHeld } from '@/types/tick'

function contendedHeld(number: number, contention: TickContention | null): TickHeld {
  return { number, kind: 'issue', stage: 'implement', reason: 'contended', contention, recommend: null, escalation: null }
}

function contention(blocker: number, blockers: readonly number[], paths: readonly string[]): TickContention {
  return { blocker, blockers, blockerStage: 'plan', depth: 1, paths }
}

describe('heldDetailCopy — contended', () => {
  it.each([
    ['single blocker', contendedHeld(12, contention(9, [9], ['a.ts', 'b.ts'])), '#12 is behind #9 — 2 contended files.'],
    ['two blockers', contendedHeld(12, contention(9, [9, 10], ['a.ts', 'b.ts', 'c.ts'])), '#12 is behind #9 and #10 — 3 contended files.'],
    ['three blockers', contendedHeld(12, contention(9, [9, 10, 11], ['a.ts'])), '#12 is behind #9, #10 and #11 — 1 contended file.'],
    ['blockers empty falls back to blocker', contendedHeld(12, contention(9, [], ['a.ts', 'b.ts'])), '#12 is behind #9 — 2 contended files.'],
    ['null contention', contendedHeld(12, null), '#12 is contended, with no detail reported.'],
  ])('%s', (_name, held, expected) => {
    expect(heldDetailCopy(held)).toBe(expected)
  })
})
