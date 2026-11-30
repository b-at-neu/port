import { describe, expect, it } from 'vitest'
import { connectModel, setupModel, teamChoice } from '@/renderer/pages/repositories/tickets-model'
import type { LinearSetupResult } from '@/types/linear'

const github = { tracker: 'github', ticketPrefix: 'WID' } as const
const linear = { tracker: 'linear', ticketPrefix: 'ENG' } as const
const teams = [{ key: 'ENG' }, { key: 'GAD' }]

describe('teamChoice', () => {
  it.each([
    ['the URL wins', linear, 'GAD', teams, 'GAD'],
    ['a Linear config comes next', linear, null, teams, 'ENG'],
    ['a lone team is chosen', github, undefined, [{ key: 'GAD' }], 'GAD'],
    ['several teams need a choice', github, null, teams, null],
    ['no teams means none', github, null, [], null],
  ] as const)('%s', (_name, config, search, list, expected) => {
    expect(teamChoice(config, search, list)).toBe(expected)
  })
})

const stamp = { team: 'GAD', checkedAt: '2026-01-01T00:00:00.000Z' } as const

const problem = (kind: 'state-missing' | 'label-missing' | 'state-wrong-type', name: string) => ({ kind, team: 'GAD', name, type: 'backlog', message: `${name} problem` }) as const

describe('setupModel', () => {
  it('passes cleanly', () => {
    expect(setupModel({ ...stamp, kind: 'passed', warnings: [] })).toMatchObject({ pill: { status: 'success' }, problems: [], needsLinear: false })
  })

  it('reports unavailable with its message', () => {
    expect(setupModel({ ...stamp, kind: 'unavailable', message: 'offline' })).toMatchObject({ pill: { status: 'attention' }, problems: ['offline'] })
  })

  it.each([
    ['only creatable', [problem('state-missing', 'Revising'), problem('label-missing', 'Port')], { states: ['Revising'], labels: ['Port'] }, false],
    ['mixed', [problem('state-missing', 'Revising'), problem('state-wrong-type', 'Approved')], { states: ['Revising'], labels: [] }, true],
    ['none creatable', [problem('state-wrong-type', 'Approved')], { states: [], labels: [] }, true],
  ] as const)('%s', (_name, problems, creatable, needsLinear) => {
    const result: LinearSetupResult = { ...stamp, kind: 'failed', problems: [...problems], warnings: [] }
    expect(setupModel(result)).toMatchObject({ creatable, needsLinear, pill: { status: 'danger' } })
  })
})

describe('connectModel', () => {
  const passed: LinearSetupResult = { ...stamp, kind: 'passed', warnings: [] }
  const failed: LinearSetupResult = { ...stamp, kind: 'failed', problems: [], warnings: [] }

  it.each([
    ['already on that team', linear, 'ENG', passed, 'hidden'],
    ['another team before any check', linear, 'GAD', undefined, 'disabled'],
    ['a failed check', github, 'ENG', failed, 'disabled'],
    ['a passed check', github, 'ENG', passed, 'ready'],
    ['a passed check for another team', linear, 'GAD', passed, 'ready'],
  ] as const)('%s', (_name, config, team, setup, kind) => {
    expect(connectModel(config, team, setup).kind).toBe(kind)
  })
})
