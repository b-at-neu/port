// Runs over the shared case table also run against the reclaimer's own `correlate` export, so the two ladders can never silently disagree.
import { describe, expect, it } from 'vitest'
import { correlate } from '@/main/repos/local/correlate'
import type { CorrelationInput } from '@/main/repos/local/correlate'
import cases from './correlation.cases.json'

interface Case {
  readonly name: string
  readonly input: CorrelationInput
  readonly expect: { readonly number: number; readonly rung: string } | null
}

const table = cases as readonly Case[]

describe('correlate — shared case table', () => {
  it('the table covers all four rung names, a #0 case, and a null case', () => {
    const rungs = new Set(table.map((c) => c.expect?.rung).filter((r): r is string => r !== undefined))
    for (const rung of ['upstream-branch', 'branch-name', 'directory-basename', 'head-subject']) {
      expect(rungs.has(rung)).toBe(true)
    }
    expect(table.some((c) => c.name.includes('#0'))).toBe(true)
    expect(table.some((c) => c.expect === null)).toBe(true)
  })

  for (const row of table) {
    it(row.name, () => {
      expect(correlate(row.input, '#')).toEqual(row.expect)
    })
  }
})

describe('correlate — a custom prefix', () => {
  const blank: CorrelationInput = { upstreamMergeRef: null, branch: null, dirBasename: null, headSubject: null }

  it.each([
    [{ upstreamMergeRef: 'refs/heads/ENG-42-fix' }, { number: 42, rung: 'upstream-branch' }],
    [{ branch: 'ENG-42-fix' }, { number: 42, rung: 'branch-name' }],
    [{ branch: 'eng-42-fix' }, { number: 42, rung: 'branch-name' }],
    [{ dirBasename: 'impl-ENG-42' }, { number: 42, rung: 'directory-basename' }],
    [{ headSubject: 'ENG-42 add the thing' }, { number: 42, rung: 'head-subject' }],
  ] as const)('matches %j', (patch, expected) => {
    expect(correlate({ ...blank, ...patch }, 'ENG')).toEqual(expected)
  })

  it.each([
    { branch: '42-fix' },
    { dirBasename: 'impl-42' },
    { headSubject: '#42 add the thing' },
    { branch: 'ENG-0-fix' },
  ])('does not match %j', (patch) => {
    expect(correlate({ ...blank, ...patch }, 'ENG')).toBeNull()
  })

  it('does not read ENG-N under the # prefix', () => {
    expect(correlate({ ...blank, branch: 'ENG-42-fix', headSubject: 'ENG-42 thing' }, '#')).toBeNull()
  })
})
