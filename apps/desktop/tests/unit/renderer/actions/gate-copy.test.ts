import { describe, expect, it } from 'vitest'
import type { OwnershipSummary } from '@/types/writes'
import { approveDisabledReason, gateDisabledReason, requestChangesDisabledReason, sessionRequiredCopy } from '@/renderer/actions/gate/copy'

const APP: OwnershipSummary = { kind: 'app', since: '2026-01-01T00:00:00Z' }
const TERMINAL: OwnershipSummary = { kind: 'terminal', since: '2026-01-01T00:00:00Z' }
const ABSENT: OwnershipSummary = { kind: 'absent' }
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

describe('session-required banner', () => {
  const ISSUE_REASON = 'touches `CLAUDE.md` in the "record the cron route exception" step. A dispatched agent can\'t edit that file.'
  const DASH_REASON = 'touches `.claude/**` in the "update the label schema" step — a dispatched agent can\'t edit those'

  it.each([
    [ISSUE_REASON, '`CLAUDE.md`'],
    [DASH_REASON, '`.claude/**`'],
  ])('app-owned note for %j keeps the path and drops the can\'t-edit clause', (reason, path) => {
    const copy = sessionRequiredCopy(1, 'T', reason, APP)
    expect(copy.note).toContain(path)
    expect(copy.note).not.toMatch(/can.t edit/i)
    expect(copy.note).not.toContain('..')
    expect(copy.launchLine).toBeNull()
  })

  it('app-owned note for a clause-only reason has no stray punctuation', () => {
    const copy = sessionRequiredCopy(1, 'T', "A dispatched agent can't edit that file.", APP)
    expect(copy.note).not.toContain('..')
    expect(copy.note).not.toMatch(/^\./)
  })

  it.each([TERMINAL, ABSENT])('%j ownership keeps the can\'t-edit clause and the launch line', (ownership) => {
    const copy = sessionRequiredCopy(1, 'T', ISSUE_REASON, ownership)
    expect(copy.note).toMatch(/can't edit that file/)
    expect(copy.note).not.toContain('..')
    expect(copy.launchLine).not.toBeNull()
  })
})
