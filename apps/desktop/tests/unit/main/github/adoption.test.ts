import { describe, expect, it } from 'vitest'
import { parseAdoptionFacts, parseRules, readMergeBranchProtected } from '@/main/github/adoption'
import type { GitHubReadContext } from '@/main/github/context'

const NAMES = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
const PRS = { nodes: [{ baseRefName: 'dev', headRefName: 'x' }, { baseRefName: 7, headRefName: 'y' }] }

function body(repository: Record<string, unknown>, errors?: unknown): string {
  return JSON.stringify({ data: { repository }, ...(errors === undefined ? {} : { errors }) })
}

const present = Object.fromEntries(NAMES.map((name, index) => [`l${index}`, { name }]))

describe('parseAdoptionFacts', () => {
  it('reports present labels and the merged pull requests', () => {
    expect(parseAdoptionFacts(body({ ...present, merged: PRS }), NAMES)).toEqual({
      labels: { existing: NAMES, missing: [] },
      merged: [{ base: 'dev', head: 'x' }],
      problem: null,
    })
  })

  it('reads a null alias as a missing label', () => {
    const facts = parseAdoptionFacts(body({ ...present, l1: null, l4: null, merged: PRS }), NAMES)
    expect(facts.labels?.missing).toEqual(['b', 'e'])
  })

  it('keeps usable data beside an error on one alias', () => {
    const facts = parseAdoptionFacts(body({ ...present, l3: null, merged: PRS }, [{ message: 'boom', path: ['repository', 'l3'] }]), NAMES)
    expect(facts.labels).toBeNull()
    expect(facts.merged).toHaveLength(1)
  })

  it('drops the merged list when its alias errored', () => {
    const facts = parseAdoptionFacts(body({ ...present, merged: null }, [{ message: 'boom', path: ['repository', 'merged'] }]), NAMES)
    expect(facts.labels?.existing).toEqual(NAMES)
    expect(facts.merged).toBeNull()
  })

  it('trusts nothing after an anonymous error', () => {
    const facts = parseAdoptionFacts(body({ ...present, merged: PRS }, [{ message: 'boom' }]), NAMES)
    expect(facts).toMatchObject({ labels: null, merged: null })
    expect(facts.problem).not.toBeNull()
  })
})

describe('parseRules', () => {
  it.each<[string, string, boolean | null]>([
    ['empty', '[]', false],
    ['non-empty', '[{"type":"pull_request"}]', true],
    ['not an array', '{"message":"Not Found"}', null],
    ['not JSON', 'nope', null],
  ])('%s', (_name, text, expected) => {
    expect(parseRules(text)).toBe(expected)
  })
})

describe('readMergeBranchProtected', () => {
  it('makes no request for an unsafe branch name', async () => {
    let calls = 0
    const githubHttp = () => {
      calls++
      return Promise.resolve({ ok: true, status: 200, headers: {}, body: '[]' })
    }
    const ctx = { githubHttp } as unknown as GitHubReadContext
    expect(await readMergeBranchProtected(ctx, { repo: { owner: 'o', name: 'n' }, branch: 'a b;rm' })).toBeNull()
    expect(calls).toBe(0)
  })
})
