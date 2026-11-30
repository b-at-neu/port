import { describe, expect, it } from 'vitest'
import { branchTicket, closingReference, ticketOfPullRequest, titleTicket } from '@/utils/tickets/pull-request'

describe('branchTicket', () => {
  it.each([
    ['#', '12-the-fix', 12],
    ['#', 'ENG-12-the-fix', null],
    ['#', '12', null],
    ['#', '0-zero', null],
    ['#', null, null],
    ['ENG', 'ENG-12-the-fix', 12],
    ['ENG', 'eng-12-the-fix', 12],
    ['ENG', 'ENG-123-the-fix', 123],
    ['ENG', 'ENG-0-zero', null],
    ['ENG', '1234-the-fix', null],
    ['ENG', 'feature/ENG-12-x', null],
    ['ENG', null, null],
  ])('under %s, %j names %j', (prefix, headRefName, expected) => {
    expect(branchTicket(prefix, headRefName)).toBe(expected)
  })
})

describe('closingReference', () => {
  it.each([
    ['#', 'Closes #52\n\nbody', 52],
    ['#', 'intro\nfixes #52', 52],
    ['#', 'see #52', null],
    ['#', 'Closes #0', null],
    ['#', 'Closes ENG-52', null],
    ['ENG', 'Closes ENG-52\n\nbody', 52],
    ['ENG', 'closes eng-52', 52],
    ['ENG', 'Closes #52', null],
  ])('under %s, %j names %j', (prefix, body, expected) => {
    expect(closingReference(body, prefix)).toBe(expected)
  })
})

describe('titleTicket', () => {
  it.each([
    ['#', '#12 add the thing', 12],
    ['#', 'add #12', null],
    ['ENG', 'ENG-12 add the thing', 12],
    ['ENG', 'eng-12 add the thing', 12],
    ['ENG', 'ENG-12', 12],
    ['ENG', 'ENG-0 add', null],
    ['ENG', 'add ENG-12', null],
  ])('under %s, %j names %j', (prefix, title, expected) => {
    expect(titleTicket(prefix, title)).toBe(expected)
  })
})

describe('ticketOfPullRequest', () => {
  const pr = (overrides: Partial<Parameters<typeof ticketOfPullRequest>[1]> = {}) => ({ body: null, headRefName: null, title: null, ...overrides })

  it.each([
    ['the body alone', pr({ body: 'Closes ENG-1' }), 1],
    ['the branch alone', pr({ headRefName: 'ENG-2-x' }), 2],
    ['the title alone', pr({ title: 'ENG-3 x' }), 3],
    ['the body over the branch and title', pr({ body: 'Closes ENG-1', headRefName: 'ENG-2-x', title: 'ENG-3 x' }), 1],
    ['the branch over the title', pr({ headRefName: 'ENG-2-x', title: 'ENG-3 x' }), 2],
    ['no source', pr(), null],
    ['a body that closes nothing, falling through to the branch', pr({ body: 'see ENG-1', headRefName: 'ENG-2-x' }), 2],
  ])('resolves %s', (_name, input, expected) => {
    expect(ticketOfPullRequest('ENG', input)).toBe(expected)
  })

  it('resolves a GitHub pull request by Closes #N, branch or title alike', () => {
    expect(ticketOfPullRequest('#', pr({ body: 'Closes #7' }))).toBe(7)
    expect(ticketOfPullRequest('#', pr({ headRefName: '7-x' }))).toBe(7)
    expect(ticketOfPullRequest('#', pr({ title: '#7 x' }))).toBe(7)
  })
})
