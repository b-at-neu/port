import { describe, expect, it } from 'vitest'
import { planMirror } from '@/main/linear/tracker/mirror'
import { catalogue, issueNode, LINEAR_VOCABULARY } from '../../../../support/linear-issue'

interface Want {
  addNames: string[]
  removeNames: string[]
  addAssignees: string[]
  removeAssignees: string[]
  done: boolean
}
const none: Want = { addNames: [], removeNames: [], addAssignees: [], removeAssignees: [], done: false }
const plan = (node = issueNode(), want: Partial<Want> = {}, viewer: string | null = 'octo') => planMirror(node, { ...none, ...want }, catalogue, LINEAR_VOCABULARY, viewer)

describe('planMirror', () => {
  it('is a no-op when nothing differs', () => {
    expect(plan()).toEqual({ kind: 'no-op' })
  })

  it('moves to the configured state, matched case-insensitively', () => {
    expect(plan(issueNode(), { addNames: ['Implementing'], removeNames: ['Planning'] })).toEqual({ kind: 'plan', plan: { stateId: 's-impl', addedLabelIds: [], removedLabelIds: [] } })
  })

  it('leaves the state alone for a held ticket, which names none', () => {
    expect(plan(issueNode(), { removeNames: ['Planning', 'Implementing'] })).toEqual({ kind: 'no-op' })
  })

  it('moves a done ticket to the lowest-position completed state', () => {
    expect(plan(issueNode(), { done: true })).toMatchObject({ kind: 'plan', plan: { stateId: 's-done' } })
  })

  it('leaves a done ticket that is already completed', () => {
    expect(plan(issueNode({ state: { id: 'x', name: 'Shipped', type: 'completed' } }), { done: true })).toEqual({ kind: 'no-op' })
  })

  it('adds and removes only the port labels, preferring the team label', () => {
    const node = issueNode({ labels: { nodes: [{ id: 'l-port', name: 'port' }, { id: 'l-other', name: 'bug' }], pageInfo: { hasNextPage: false } } })
    expect(plan(node, { addNames: ['Needs you'], removeNames: ['Port'] })).toEqual({ kind: 'plan', plan: { addedLabelIds: ['l-needs-team'], removedLabelIds: ['l-port'] } })
  })

  it('assigns the viewer and clears only the viewer', () => {
    expect(plan(issueNode(), { addAssignees: ['octo', 'someone'] })).toMatchObject({ kind: 'plan', plan: { assigneeId: 'viewer-1' } })
    const mine = issueNode({ assignee: { id: 'viewer-1', displayName: 'Me', isMe: true } })
    expect(plan(mine, { removeAssignees: ['octo'] })).toMatchObject({ kind: 'plan', plan: { assigneeId: null } })
    const theirs = issueNode({ assignee: { id: 'u2', displayName: 'Them', isMe: false } })
    expect(plan(theirs, { removeAssignees: ['octo'] })).toEqual({ kind: 'no-op' })
  })

  it('reports a state or label the team does not have as unresolvable', () => {
    const bare = { ...catalogue, states: [], labels: [] }
    expect(planMirror(issueNode(), { ...none, addNames: ['Implementing', 'Port'] }, bare, LINEAR_VOCABULARY, null)).toEqual({ kind: 'unresolvable', keys: ['Implementing', 'Port'] })
  })
})
