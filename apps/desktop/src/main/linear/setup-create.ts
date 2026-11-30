// Adds the states and labels a setup check found missing. Never renames, retypes or regroups one that exists.
import { z } from 'zod'
import { runLinear, type LinearContext, type LinearResult } from '@/main/linear/client'
import { readTeam } from '@/main/linear/reads'
import type { Creatable, LinearSetupResult, LinearSetupSubject } from '@/types/linear'
import { DISPLAY_DEFAULTS } from '@/utils/labels/display'

const CREATE_STATE = 'mutation CreateState($input: WorkflowStateCreateInput!) { workflowStateCreate(input: $input) { success } }'

const CREATE_LABEL = 'mutation CreateLabel($input: IssueLabelCreateInput!) { issueLabelCreate(input: $input) { success } }'

const stateSchema = z.object({ workflowStateCreate: z.object({ success: z.boolean() }) })

const labelSchema = z.object({ issueLabelCreate: z.object({ success: z.boolean() }) })

export interface CreateOutcome {
  readonly created: readonly string[]
  readonly failure: { readonly name: string; readonly kind: string; readonly message: string } | null
}

/** Only `state-missing` and `label-missing` problems of a failed check; every other problem needs a person in Linear. */
export function creatablesOf(subject: LinearSetupSubject, result: LinearSetupResult): Creatable[] {
  if (result.kind !== 'failed') return []
  return result.problems.flatMap((problem): Creatable[] => {
    if (problem.kind !== 'state-missing' && problem.kind !== 'label-missing') return []
    const label = subject.displayVocabulary.labels.find((candidate) => candidate.name.toLowerCase() === problem.name.toLowerCase())
    const def = DISPLAY_DEFAULTS.find((candidate) => candidate.key === label?.key)
    if (label === undefined || def === undefined) return []
    return [{ kind: problem.kind === 'state-missing' ? 'state' : 'label', key: label.key, name: problem.name, color: `#${def.color}` }]
  })
}

function plural(items: readonly Creatable[]): string {
  return items.every((item) => item.kind === 'state') ? 'states' : items.every((item) => item.kind === 'label') ? 'labels' : 'states and labels'
}

function rightsMessage(team: string, created: readonly string[], remaining: readonly Creatable[]): string {
  const lead = created.length === 0 ? '' : `Created ${created.join(', ')}. `
  return `${lead}Your Linear API key isn't allowed to create ${plural(remaining)} on team ${team}, so ${remaining.map((item) => item.name).join(', ')} still need adding. Ask a Linear admin to add them, or save a key from an account that can.`
}

/** `success: false` is a `graphql` failure, never a created item. */
async function createOne(ctx: LinearContext, teamId: string, item: Creatable): Promise<LinearResult<true>> {
  const reply =
    item.kind === 'state'
      ? await runLinear(ctx, CREATE_STATE, { input: { teamId, name: item.name, type: 'started', color: item.color } }, stateSchema)
      : await runLinear(ctx, CREATE_LABEL, { input: { teamId, name: item.name, color: item.color } }, labelSchema)
  if (!reply.ok) return reply
  const success = 'workflowStateCreate' in reply.value ? reply.value.workflowStateCreate.success : reply.value.issueLabelCreate.success
  return success ? { ok: true, value: true } : { ok: false, kind: 'graphql', message: `Linear didn't create ${item.name}.` }
}

/** Stops at the first failure; `forbidden` is reported in plain words naming everything not yet created. */
export async function createMissing(ctx: LinearContext, subject: LinearSetupSubject, creatables: readonly Creatable[]): Promise<CreateOutcome> {
  const team = subject.ticketPrefix
  const teamRead = await readTeam(ctx, team)
  const created: string[] = []
  if (!teamRead.ok) return { created, failure: { name: team, kind: teamRead.kind, message: teamRead.message } }
  const teamId = teamRead.value.id

  for (const [index, item] of creatables.entries()) {
    const reply = await createOne(ctx, teamId, item)
    if (reply.ok) {
      created.push(item.name)
      continue
    }
    const message = reply.kind === 'forbidden' ? rightsMessage(team, created, creatables.slice(index)) : reply.message
    return { created, failure: { name: item.name, kind: reply.kind, message } }
  }
  return { created, failure: null }
}
