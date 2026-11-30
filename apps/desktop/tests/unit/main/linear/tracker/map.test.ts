import { describe, expect, it } from 'vitest'
import { assigneesOf, blockersOf, itemState, labelsOf, stateNamesOf, toResolvedItem } from '@/main/linear/tracker/map'
import { issueNode, LINEAR_VOCABULARY } from '../../../../support/linear-issue'

const stateNames = stateNamesOf(LINEAR_VOCABULARY)

describe('itemState', () => {
  it.each([
    ['started', 'OPEN'],
    ['unstarted', 'OPEN'],
    ['completed', 'CLOSED'],
    ['canceled', 'CLOSED'],
  ])('maps a %s state to %s', (type, expected) => {
    expect(itemState(issueNode({ state: { id: 's', name: 'X', type } }))).toBe(expected)
  })
})

describe('labelsOf', () => {
  it('adds the workflow state when it is a configured stage state, in any case', () => {
    const node = issueNode({ state: { id: 's', name: 'IMPLEMENTING', type: 'started' }, labels: { nodes: [{ id: 'l', name: 'bug' }], pageInfo: { hasNextPage: false } } })
    expect(labelsOf(node, stateNames)).toEqual(['bug', 'IMPLEMENTING'])
  })

  it('leaves out a state that is not configured', () => {
    expect(labelsOf(issueNode({ state: { id: 's', name: 'Backlog', type: 'unstarted' } }), stateNames)).toEqual([])
  })
})

describe('assigneesOf', () => {
  it('reports the viewer as the GitHub login', () => {
    expect(assigneesOf(issueNode({ assignee: { id: 'u', displayName: 'Ann', isMe: true } }), 'octo')).toEqual(['octo'])
  })

  it('reports anyone else as linear:<displayName>', () => {
    expect(assigneesOf(issueNode({ assignee: { id: 'u', displayName: 'Bob', isMe: false } }), 'octo')).toEqual(['linear:Bob'])
  })

  it('reports no assignee as none', () => {
    expect(assigneesOf(issueNode(), 'octo')).toEqual([])
  })
})

describe('blockersOf', () => {
  const relation = (type: string, number: number, stateType: string) => ({ type, issue: { number, title: `T${String(number)}`, url: `u${String(number)}`, state: { type: stateType } } })

  it('reports blocks relations with their own state and ignores other relation types', () => {
    const node = issueNode({ inverseRelations: { nodes: [relation('blocks', 1, 'started'), relation('blocks', 2, 'completed'), relation('related', 3, 'started')], pageInfo: { hasNextPage: false } } })
    expect(blockersOf(node)).toEqual({
      ok: true,
      open: [
        { number: 1, title: 'T1', url: 'u1', state: 'OPEN' },
        { number: 2, title: 'T2', url: 'u2', state: 'CLOSED' },
      ],
      shown: 2,
      total: 2,
    })
  })
})

describe('toResolvedItem', () => {
  it('takes the close time from completion, then cancellation', () => {
    const done = toResolvedItem(issueNode({ state: { id: 's', name: 'Done', type: 'completed' }, completedAt: '2026-02-01T00:00:00.000Z' }), { stateNames, viewerLogin: null })
    const canceled = toResolvedItem(issueNode({ state: { id: 's', name: 'Cut', type: 'canceled' }, canceledAt: '2026-03-01T00:00:00.000Z' }), { stateNames, viewerLogin: null })
    expect([done.state, done.closedAt, canceled.state, canceled.closedAt]).toEqual(['CLOSED', '2026-02-01T00:00:00.000Z', 'CLOSED', '2026-03-01T00:00:00.000Z'])
  })

  it('is always an issue that never merged', () => {
    expect(toResolvedItem(issueNode(), { stateNames, viewerLogin: null })).toMatchObject({ kind: 'issue', mergedAt: null, headRefName: null, number: 7 })
  })
})
