import { describe, expect, it } from 'vitest'
import type { SessionPhase } from '@/types/hosting'
import { isRunningSession, isTurnActive } from '@/utils/stage/live'

const PHASES: readonly { readonly phase: SessionPhase; readonly running: boolean; readonly turnActive: boolean }[] = [
  { phase: 'starting', running: true, turnActive: true },
  { phase: 'ready', running: true, turnActive: false },
  { phase: 'streaming', running: true, turnActive: true },
  { phase: 'interrupting', running: true, turnActive: false },
  { phase: 'closing', running: false, turnActive: false },
  { phase: 'ended', running: false, turnActive: false },
]

describe('session phase predicates', () => {
  it.each(PHASES)('$phase', ({ phase, running, turnActive }) => {
    expect(isRunningSession(phase)).toBe(running)
    expect(isTurnActive(phase)).toBe(turnActive)
  })
})
