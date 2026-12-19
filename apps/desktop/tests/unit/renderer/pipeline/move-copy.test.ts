import { describe, expect, it } from 'vitest'
import type { ItemOverrideResult } from '@/types/actions'
import type { WriteOutcome } from '@/types/writes'
import { overrideResultToast } from '@/renderer/pipeline/move-copy'

const NOW = new Date('2026-01-01T00:00:00Z')

function ok(outcome: WriteOutcome, startsNow = false): ItemOverrideResult {
  return { ok: true, outcome, ended: false, startsNow }
}

describe('overrideResultToast', () => {
  it('reports success when the label mirror found nothing to write', () => {
    const toast = overrideResultToast(7, 'implement', ok({ kind: 'no-op' }, true), NOW, false)
    expect(toast.tone).toBe('success')
    expect(toast.title).toBe('Moved #7 to Implement. The implement agent starts now.')
  })

  it('reports success for an applied write that waits in the queue', () => {
    const toast = overrideResultToast(7, 'review', ok({ kind: 'applied', argv: [] }), NOW, false)
    expect(toast.tone).toBe('success')
    expect(toast.title).toBe('Moved #7 to Review. It waits in the queue until the repository runs it.')
  })

  it('reports a no-agent move to merge as success', () => {
    expect(overrideResultToast(7, 'merge', ok({ kind: 'no-op' }), NOW, false).title).toBe('Moved #7 to Ready to merge.')
  })

  it('reports a stale label as info', () => {
    const toast = overrideResultToast(7, 'plan', ok({ kind: 'mirror-failed', mirror: { kind: 'item-unavailable' } }), NOW, false)
    expect(toast.tone).toBe('info')
    expect(toast.title).toContain("label couldn't be updated")
  })

  it('reports a refusal as an error', () => {
    expect(overrideResultToast(7, 'plan', { ok: false, reason: 'moved', expected: 'a', observed: 'b' }, NOW, false).tone).toBe('error')
    expect(overrideResultToast(7, 'plan', ok({ kind: 'state-unsaved', message: 'disk full' }), NOW, false).tone).toBe('error')
  })
})
