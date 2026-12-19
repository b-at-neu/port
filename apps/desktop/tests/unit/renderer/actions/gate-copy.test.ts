import { describe, expect, it } from 'vitest'
import type { OwnershipSummary } from '@/types/writes'
import { approveDisabledReason, gateDisabledReason, requestChangesDisabledReason } from '@/renderer/actions/gate/copy'

const APP: OwnershipSummary = { kind: 'app', since: '2026-01-01T00:00:00Z' }
const UNREADABLE: OwnershipSummary = { kind: 'unreadable', path: '.port/cockpit.json', message: 'bad json' }

describe('plan gate button reasons', () => {
  it.each(['', '   \n'])('blank feedback %j disables Request changes only', (text) => {
    expect(requestChangesDisabledReason(APP, text)).toBe('Write feedback first.')
    expect(approveDisabledReason(APP, text)).toBeNull()
  })

  it('typed feedback disables Approve only', () => {
    expect(requestChangesDisabledReason(APP, 'Split it.')).toBeNull()
    expect(approveDisabledReason(APP, 'Split it.')).toBe('Clear the feedback to approve, or send it with Request changes.')
  })

  it.each(['', 'Split it.'])('unreadable ownership wins over feedback %j', (text) => {
    const reason = gateDisabledReason(UNREADABLE)
    expect(reason).not.toBeNull()
    expect(requestChangesDisabledReason(UNREADABLE, text)).toBe(reason)
    expect(approveDisabledReason(UNREADABLE, text)).toBe(reason)
  })
})
