import { describe, expect, it } from 'vitest'
import { mergeApproved, mockupLabelRefusal, showMockupsInput, withMockupsSection, type MockupEntry } from '@/utils/scope/mockups'
import type { TicketProposal } from '@/utils/scope/proposal'

function entry(label: string, file = `${label}.png`): MockupEntry {
  return { label, refs: [], light: { file, image: 'data:image/png;base64,AA==' }, dark: { file: `dark-${file}`, image: 'data:image/png;base64,AB==' } }
}

function fragment(label: string): { label: string; html: string; refs: string[] } {
  return { label, html: '<p>x</p>', refs: [] }
}

describe('showMockupsInput', () => {
  const many = (count: number) => Array.from({ length: count }, (_, index) => fragment(`Screen ${index}`))
  it.each([
    ['no mockups', [], false],
    ['one mockup', many(1), true],
    ['twelve mockups', many(12), true],
    ['thirteen mockups', many(13), false],
    ['duplicate labels', [fragment('A'), fragment('A')], false],
    ['a bracket in a label', [fragment('A]')], false],
    ['a line break in a label', [fragment('A\nB')], false],
  ])('%s', (_name, mockups, valid) => {
    expect(showMockupsInput.safeParse({ mockups }).success).toBe(valid)
  })

  it.each([
    ['width below the floor', { width: 100 }, false],
    ['height above the ceiling', { height: 5_000 }, false],
    ['in-range size and scrolls', { width: 800, height: 600, scrolls: true }, true],
    ['an old theme key is stripped', { theme: 'dark' }, true],
  ])('%s', (_name, extra, valid) => {
    expect(showMockupsInput.safeParse({ mockups: [{ ...fragment('A'), ...extra }] }).success).toBe(valid)
  })
})

describe('mergeApproved', () => {
  it('replaces a mockup of the same label in place and appends new ones', () => {
    const prior = [entry('A', 'old-1.png'), entry('B')]
    const merged = mergeApproved(prior, { setId: 's2', mockups: [entry('A', 'new-1.png'), entry('C')] })
    expect(merged.map((item) => [item.label, item.light.file])).toEqual([
      ['A', 'new-1.png'],
      ['B', 'B.png'],
      ['C', 'C.png'],
    ])
  })
})

describe('mockupLabelRefusal', () => {
  const proposal = (mockups: string[]) => ({ tickets: [{ ref: 'T1', mockups }] }) as unknown as TicketProposal
  it.each([
    ['every label approved', ['A'], [entry('A')], false],
    ['no labels named', [], [], false],
    ['an unapproved label', ['B'], [entry('A')], true],
    ['nothing approved yet', ['A'], [], true],
  ])('%s', (_name, names, approved, refused) => {
    expect(mockupLabelRefusal(proposal(names), approved) !== null).toBe(refused)
  })
})

describe('withMockupsSection', () => {
  const published = [{ label: 'A', url: 'https://example.test/a.png', darkUrl: 'https://example.test/a-dark.png' }]
  it('leaves the body alone for no mockups', () => {
    expect(withMockupsSection('Body.', [])).toBe('Body.')
  })
  it('appends a section when there is none', () => {
    const body = withMockupsSection('Body.\n\n## Size\n\n3 files.', published)
    expect(body).toContain('## Size')
    expect(body.indexOf('## Mockups')).toBeGreaterThan(body.indexOf('## Size'))
    expect(body).toContain('![A](https://example.test/a.png)')
    expect(body).toContain('![A (dark)](https://example.test/a-dark.png)')
  })
  it('replaces an existing section up to the next heading and is idempotent', () => {
    const once = withMockupsSection('Body.\n\n## Mockups\n\nold\n\n## Size\n\n3 files.', published)
    expect(once).not.toContain('old')
    expect(once).toContain('## Size')
    expect(once.match(/## Mockups/g)).toHaveLength(1)
    expect(withMockupsSection(once, published)).toBe(once)
  })
})
