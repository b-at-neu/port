// The read-only check that a Linear team is set up for port. Every outcome is a value; the key is never in one.
import { z } from 'zod'
import { runLinear, type LinearContext } from '@/main/linear/client'
import type { Platform } from '@/main/platform'
import type { LinearSetupProblem, LinearSetupResult, LinearSetupSubject, LinearSetupWarning } from '@/types/linear'
import { LABEL_MAP_KEYS, STATE_MAP_KEYS } from '@/utils/labels/display'

const SETUP = `query Setup($key: String!, $port: String!, $needsYou: String!) {
  teams(filter: { key: { eq: $key } }, first: 2) {
    nodes { id key name states(first: 250) { nodes { id name type } pageInfo { hasNextPage } } }
  }
  issueLabels(filter: { or: [{ name: { eqIgnoreCase: $port } }, { name: { eqIgnoreCase: $needsYou } }] }, first: 50) {
    nodes { id name isGroup team { id } }
  }
}`

const GIT_AUTOMATION = 'query GitAutomation($teamId: String!) { team(id: $teamId) { gitAutomationStates(first: 50) { nodes { event state { name } } } } }'

const setupSchema = z.object({
  teams: z.object({
    nodes: z.array(
      z.object({
        id: z.string(),
        key: z.string(),
        name: z.string(),
        states: z.object({ nodes: z.array(z.object({ id: z.string(), name: z.string(), type: z.string() })), pageInfo: z.object({ hasNextPage: z.boolean() }) }),
      }),
    ),
  }),
  issueLabels: z.object({ nodes: z.array(z.object({ id: z.string(), name: z.string(), isGroup: z.boolean(), team: z.object({ id: z.string() }).nullable() })) }),
})

const automationSchema = z.object({
  team: z.object({ gitAutomationStates: z.object({ nodes: z.array(z.object({ event: z.string(), state: z.object({ name: z.string() }).nullable() })) }) }),
})

type SetupRead = z.infer<typeof setupSchema>
type SetupTeam = SetupRead['teams']['nodes'][number]
export type SetupAutomation = z.infer<typeof automationSchema>['team']['gitAutomationStates']['nodes']

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

const AUTOMATION_EVENTS = {
  draft: 'a draft PR is opened',
  start: 'a PR is opened',
  review: 'a review is requested',
  mergeable: 'a PR is ready to merge',
} as const

function isAutomationEvent(event: string): event is keyof typeof AUTOMATION_EVENTS {
  return event in AUTOMATION_EVENTS
}

function namesOf(subject: LinearSetupSubject, keys: readonly string[]): string[] {
  return subject.displayVocabulary.labels.filter((label) => keys.includes(label.key)).map((label) => label.name)
}

function stateProblems(team: string, names: readonly string[], states: SetupTeam['states']['nodes']): LinearSetupProblem[] {
  return names.flatMap((name): LinearSetupProblem[] => {
    const matches = states.filter((state) => state.name.toLowerCase() === name.toLowerCase())
    const [only] = matches
    if (only === undefined) return [{ kind: 'state-missing', team, name, message: `No state called ${name} on team ${team}.` }]
    if (matches.length > 1) return [{ kind: 'state-duplicated', team, name, count: matches.length, message: `${String(matches.length)} states called ${name} on team ${team}; port needs exactly one.` }]
    if (only.type !== 'started') return [{ kind: 'state-wrong-type', team, name, type: only.type, message: `${name} on team ${team} is a ${only.type} state; port needs it in the Started group.` }]
    return []
  })
}

function labelProblems(team: string, teamId: string, names: readonly string[], labels: SetupRead['issueLabels']['nodes']): LinearSetupProblem[] {
  return names.flatMap((name): LinearSetupProblem[] => {
    const candidates = labels.filter((label) => label.name.toLowerCase() === name.toLowerCase() && (label.team === null || label.team.id === teamId))
    if (candidates.length === 0) return [{ kind: 'label-missing', team, name, message: `No label called ${name} on team ${team} or in the workspace.` }]
    if (candidates.every((label) => label.isGroup)) return [{ kind: 'label-is-group', team, name, message: `The label ${name} on team ${team} is a label group, so it can't go on a ticket.` }]
    return []
  })
}

function automationWarnings(team: string, automation: SetupAutomation | null): LinearSetupWarning[] {
  if (automation === null) {
    return [{ kind: 'git-automation-unknown', message: `port couldn't read team ${team}'s pull request automations. In Linear's team settings, turn off any that move tickets when a PR is opened or reviewed. Keep the one on merge.` }]
  }
  return automation.flatMap((node): LinearSetupWarning[] => {
    if (!isAutomationEvent(node.event) || node.state === null) return []
    const message = `Linear moves team ${team}'s tickets to ${node.state.name} when ${AUTOMATION_EVENTS[node.event]}. Turn it off in Linear's team settings so it doesn't fight port. Keep the one on merge.`
    return [{ kind: 'git-automation', event: node.event, state: node.state.name, message }]
  })
}

/** `automation` is `null` when it couldn't be read, which only ever warns. */
export function evaluateSetup(subject: LinearSetupSubject, read: SetupRead, automation: SetupAutomation | null): DistributiveOmit<Extract<LinearSetupResult, { kind: 'passed' | 'failed' }>, 'checkedAt'> {
  const team = subject.ticketPrefix
  const [node] = read.teams.nodes
  if (node === undefined) return { kind: 'failed', team, problems: [{ kind: 'team-not-found', team, message: `No Linear team with key ${team} is visible to this API key.` }], warnings: [] }
  const problems = [
    ...stateProblems(team, namesOf(subject, STATE_MAP_KEYS), node.states.nodes),
    ...labelProblems(team, node.id, namesOf(subject, LABEL_MAP_KEYS), read.issueLabels.nodes),
  ]
  const warnings = automationWarnings(team, automation)
  return problems.length === 0 ? { kind: 'passed', team, warnings } : { kind: 'failed', team, problems, warnings }
}

async function readAutomation(ctx: LinearContext, teamId: string): Promise<SetupAutomation | null> {
  const read = await runLinear(ctx, GIT_AUTOMATION, { teamId }, automationSchema)
  return read.ok ? read.value.team.gitAutomationStates.nodes : null
}

/** Fails closed: anything that stops the check from completing is `failed` or `unavailable`, never `passed`. */
export async function checkLinearSetup(ctx: LinearContext & Pick<Platform, 'clock'>, subject: LinearSetupSubject): Promise<LinearSetupResult> {
  const team = subject.ticketPrefix
  const checkedAt = ctx.clock.now().toISOString()
  const [port, needsYou] = namesOf(subject, LABEL_MAP_KEYS)
  const read = await runLinear(ctx, SETUP, { key: team, port, needsYou }, setupSchema)
  if (!read.ok) {
    switch (read.kind) {
      case 'network':
      case 'timeout':
      case 'rate-limited':
      case 'output-too-large':
      case 'graphql':
      case 'unparseable':
        return { kind: 'unavailable', team, checkedAt, message: read.message }
      default:
        return { kind: 'failed', team, checkedAt, problems: [{ kind: 'key', team, message: read.message }], warnings: [] }
    }
  }
  const [node] = read.value.teams.nodes
  if (node !== undefined && node.states.pageInfo.hasNextPage) return { kind: 'unavailable', team, checkedAt, message: `team ${team} has more states than port reads` }
  const automation = node === undefined ? null : await readAutomation(ctx, node.id)
  return { ...evaluateSetup(subject, read.value, automation), checkedAt }
}
