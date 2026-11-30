// Fixture Linear replies: two teams, a passing and a failing setup check, and the create and connect replies the Tickets tab renders.
import type { ActionOutput } from '@/types/ipc'
import type { LinearSetupResult } from '@/types/linear'

const CHECKED_AT = '2026-01-01T00:00:00.000Z'

export const FIXTURE_LINEAR_TEAMS: ActionOutput<'linear.teams'> = {
  ok: true,
  complete: true,
  teams: [
    { id: 'team-eng', key: 'ENG', name: 'Engineering' },
    { id: 'team-gad', key: 'GAD', name: 'Gadgets' },
  ],
}

/** `GAD` is missing a state and a label and has a state in the wrong group; every other key passes. */
export function fixtureLinearSetupFor(teamKey: string): LinearSetupResult {
  if (teamKey !== 'GAD') return { kind: 'passed', team: teamKey, checkedAt: CHECKED_AT, warnings: [] }
  return {
    kind: 'failed',
    team: teamKey,
    checkedAt: CHECKED_AT,
    problems: [
      { kind: 'state-missing', team: teamKey, name: 'Revising', message: 'No state called Revising on team GAD.' },
      { kind: 'label-missing', team: teamKey, name: 'Port', message: 'No label called Port on team GAD or in the workspace.' },
      { kind: 'state-wrong-type', team: teamKey, name: 'Approved', type: 'backlog', message: 'Approved on team GAD is a backlog state; port needs it in the Started group.' },
    ],
    warnings: [
      {
        kind: 'git-automation',
        event: 'start',
        state: 'In Progress',
        message: "Linear moves team GAD's tickets to In Progress when a PR is opened. Turn it off in Linear's team settings so it doesn't fight port. Keep the one on merge.",
      },
    ],
  }
}

export function fixtureLinearCreate(teamKey: string): ActionOutput<'linear.createMissing'> {
  return {
    ok: true,
    created: ['Revising'],
    failure: {
      name: 'Port',
      kind: 'forbidden',
      message: `Created Revising. Your Linear API key isn't allowed to create labels on team ${teamKey}, so Port still needs adding. Ask a Linear admin to add them, or save a key from an account that can.`,
    },
    result: fixtureLinearSetupFor(teamKey),
  }
}

export const FIXTURE_LINEAR_CONNECT: ActionOutput<'linear.connect'> = { kind: 'proposed', number: 99, url: 'https://github.com/acme/widgets/pull/99' }
