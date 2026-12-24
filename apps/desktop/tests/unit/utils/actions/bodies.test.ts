import { describe, expect, it } from 'vitest'
import { changesRequestedBody, gateClearedBody, mergeApprovedBody, planApprovedBody } from '@/utils/actions/bodies'

describe('gateClearedBody', () => {
  it.each<[string, 'revision' | 'review' | 'implementation' | 'plan', Parameters<typeof gateClearedBody>[2], string]>([
    ['alice', 'revision', { cycleGrant: true }, 'Cleared by @alice in port: back to revision.'],
    ['bob', 'review', { reviewGrant: true }, 'Cleared by @bob in port: back to review.'],
    ['carol', 'implementation', undefined, 'Cleared by @carol in port: back to implementation.'],
    ['dave', 'plan', undefined, 'Cleared by @dave in port: back to plan.'],
  ])('names %s as the clearer for route %s', (by, route, opts, expected) => {
    const body = gateClearedBody(route, by, opts)
    expect(body).toContain(expected)
  })

  it('returns null for review route without a grant', () => {
    expect(gateClearedBody('review', 'carol', undefined)).toBeNull()
  })

  it('returns null for revision route without a grant', () => {
    expect(gateClearedBody('revision', 'carol', undefined)).toBeNull()
  })

  it('includes the login in a cycle-grant body', () => {
    const body = gateClearedBody('revision', 'dave', { cycleGrant: true })
    expect(body).toContain('Cleared by @dave in port: back to revision.')
    expect(body).toContain('### Cycle grant')
  })

  it('includes the login in a review-grant body', () => {
    const body = gateClearedBody('review', 'eve', { reviewGrant: true })
    expect(body).toContain('Cleared by @eve in port: back to review.')
    expect(body).toContain('### Review grant')
  })
})

describe('changesRequestedBody', () => {
  it.each([
    ['alice', 'sha1', 'approval', 'fix it'],
    ['bob', 'deadbeef', 'escalation', 'try again'],
  ] as const)('names %s as the requester', (by, sha, after, note) => {
    const body = changesRequestedBody(sha, by, note, after)
    expect(body).toContain(`Requested by @${by} on \`${sha}\`, after ${after}:`)
    expect(body).toContain(note)
  })
})

describe('planApprovedBody', () => {
  it.each(['alice', 'bob', 'carol'])('names %s as the approver', (by) => {
    expect(planApprovedBody(by)).toBe(`## Plan approved\nApproved by @${by} in port.`)
  })
})

describe('mergeApprovedBody', () => {
  it.each(['alice', 'bob', 'carol'])('names %s as the approver', (by) => {
    expect(mergeApprovedBody(by)).toBe(`## Approved for merge\nApproved by @${by} in port.`)
  })
})
