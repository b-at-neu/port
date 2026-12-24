import { describe, expect, it } from 'vitest'
import { ticketOfDisplay, type TicketOfDisplayParams } from '@/main/pipeline/state/seed'
import { ticketOfKeys, type TicketOfKeysParams } from '@/main/pipeline/state/migrate'
import { exitsOf } from '@/utils/pipeline/exits'
import type { DisplayKey } from '@/utils/labels/display'
import { REPO, NOW } from '../../../../support/tickets'

type V1Key = TicketOfKeysParams['issueKeys'][number]

function fromDisplay(keys: readonly DisplayKey[], kind: TicketOfDisplayParams['kind'] = 'issue', pr: TicketOfDisplayParams['pr'] = null): ReturnType<typeof ticketOfDisplay> {
  return ticketOfDisplay({ repo: REPO, ticket: 1, kind, keys, pr, at: NOW })
}

function fromKeys(issueKeys: readonly V1Key[], prKeys: readonly V1Key[] | null = null): ReturnType<typeof ticketOfKeys>['ticket'] {
  return ticketOfKeys({ repo: REPO, ticket: 1, issueKeys, pr: prKeys === null ? null : { number: 2, keys: prKeys, approvedAt: null }, history: [], at: NOW, mirrorFailure: null, reviewCycles: 0, stageHint: null }).ticket
}

describe('ticketOfDisplay — every seeded ticket has at least one exit', () => {
  const displayCombinations: readonly [string, readonly DisplayKey[]][] = [
    ['port alone', ['port']],
    ['port + planning', ['port', 'planning']],
    ['port + implementing', ['port', 'implementing']],
    ['port + reviewing', ['port', 'reviewing']],
    ['port + revising', ['port', 'revising']],
    ['port + planning + needsYou', ['port', 'planning', 'needsYou']],
    ['port + implementing + needsYou', ['port', 'implementing', 'needsYou']],
    ['port + reviewing + needsYou', ['port', 'reviewing', 'needsYou']],
    ['port + approved', ['port', 'approved']],
  ]

  it.each(displayCombinations)('%s has at least one exit', (_name, keys) => {
    const ticket = fromDisplay(keys)
    if (ticket === null || ticket.status.kind === 'done') return
    expect(exitsOf(ticket).length).toBeGreaterThan(0)
  })

  it('a needsYou-only seed is held/paused and resume is among its exits', () => {
    const ticket = fromDisplay(['port', 'needsYou'])
    expect(ticket).not.toBeNull()
    if (ticket === null) return
    expect(ticket.status.kind).toBe('held')
    if (ticket.status.kind !== 'held') return
    expect(ticket.status.on).toBe('paused')
    const exits = exitsOf(ticket)
    expect(exits.some((e) => e.kind === 'resume')).toBe(true)
  })

  it('a planning + needsYou seed is held/paused at plan stage', () => {
    const ticket = fromDisplay(['port', 'planning', 'needsYou'])
    expect(ticket).not.toBeNull()
    if (ticket === null) return
    expect(ticket.stage).toBe('plan')
    expect(ticket.status.kind).toBe('held')
  })

  it('a pull-request item with needsYou is held/paused', () => {
    const ticket = fromDisplay(['port', 'reviewing', 'needsYou'], 'pull-request', { number: 5 })
    expect(ticket).not.toBeNull()
    if (ticket === null) return
    expect(ticket.status.kind).toBe('held')
    if (ticket.status.kind !== 'held') return
    expect(ticket.status.on).toBe('paused')
  })
})

describe('ticketOfKeys — every migrated ticket has at least one exit', () => {
  const v1Combinations: readonly [string, readonly V1Key[], readonly V1Key[] | null][] = [
    ['ready', ['marker', 'ready'], null],
    ['planning', ['marker', 'planning'], null],
    ['planReview', ['marker', 'planReview'], null],
    ['planChangesRequested', ['marker', 'planChangesRequested'], null],
    ['planApproved', ['marker', 'planApproved'], null],
    ['inProgress', ['marker', 'inProgress'], null],
    ['blocked', ['marker', 'blocked'], null],
    ['readyForReview', ['marker', 'prOpened'], ['marker', 'readyForReview']],
    ['reviewing', ['marker', 'prOpened'], ['marker', 'reviewing']],
    ['needsRevision', ['marker', 'prOpened'], ['marker', 'needsRevision']],
    ['revising', ['marker', 'prOpened'], ['marker', 'revising']],
    ['refreshBranch', ['marker', 'prOpened'], ['marker', 'refreshBranch']],
    ['refreshing', ['marker', 'prOpened'], ['marker', 'refreshing']],
    ['needsHuman issue', ['marker', 'needsHuman'], null],
    ['needsHuman PR', ['marker', 'prOpened'], ['marker', 'needsHuman']],
  ]

  it.each(v1Combinations)('%s has at least one exit', (_name, issueKeys, prKeys) => {
    const ticket = fromKeys(issueKeys, prKeys)
    if (ticket.status.kind === 'done') return
    expect(exitsOf(ticket).length).toBeGreaterThan(0)
  })

  it('a needsHuman-alone issue migrates to held/paused with resume', () => {
    const ticket = fromKeys(['marker', 'needsHuman'])
    expect(ticket.status.kind).toBe('held')
    if (ticket.status.kind !== 'held') return
    expect(ticket.status.on).toBe('paused')
    expect(exitsOf(ticket).some((e) => e.kind === 'resume')).toBe(true)
  })

  it('a needsHuman PR migrates to held/paused with resume', () => {
    const ticket = fromKeys(['marker', 'prOpened'], ['marker', 'needsHuman'])
    expect(ticket.status.kind).toBe('held')
    if (ticket.status.kind !== 'held') return
    expect(ticket.status.on).toBe('paused')
    expect(exitsOf(ticket).some((e) => e.kind === 'resume')).toBe(true)
  })
})
