import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { linkStack, parseStacks, planStackLink } from '@/main/github/writes/stack-link'
import type { GitHubWriteContext } from '@/main/github/context'
import type { GitHubRepoRef } from '@/types/github'
import type { GhResult } from '@/types/platform'
import type { RepoId } from '@/utils/repos'
import { createFakePlatform } from '../../../../support/fake-platform'

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

function setup(ghWrite: (repo: GitHubRepoRef, argv: readonly string[]) => Promise<GhResult>) {
  const dir = mkdtempSync(join(tmpdir(), 'port-stack-link-'))
  const platform = createFakePlatform()
  const calls: (readonly string[])[] = []
  const ctx = {
    ...platform,
    git: () => Promise.resolve({ ok: true as const, stdout: '.git\n', stderr: '' }),
    ghWrite: (_repo: GitHubRepoRef, argv: readonly string[]) => {
      calls.push(argv)
      return ghWrite(_repo, argv)
    },
  } as unknown as GitHubWriteContext
  const request = { repo: 'o/a', repoId: 'r' as RepoId, auditDir: dir }
  const audit = () =>
    readFileSync(join(dir, 'writes.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, unknown>)
  return { ctx, request, calls, audit }
}

const ok = (stdout: string): Promise<GhResult> => Promise.resolve({ ok: true as const, stdout, stderr: '' })
const fail = (stderr: string): Promise<GhResult> =>
  Promise.resolve({ ok: false as const, kind: 'unknown' as const, stdout: '', stderr })

/** Stacks payload with one three-deep stack: 1392 (closed/merged) → 1399 → 1402, stack number 1400. */
const THREE_DEEP_STACK = JSON.stringify([
  {
    id: 5765295,
    number: 1400,
    pull_requests: [
      { number: 1392, state: 'closed', merged_at: '2026-12-25T15:54:57Z' },
      { number: 1399, state: 'open', merged_at: null },
      { number: 1402, state: 'open', merged_at: null },
    ],
  },
])

/** Empty stacks array. */
const EMPTY_STACKS = '[]'

// ---------------------------------------------------------------------------
// parseStacks
// ---------------------------------------------------------------------------

describe('parseStacks', () => {
  it('returns ordered members for a well-formed payload', () => {
    const result = parseStacks(THREE_DEEP_STACK)
    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({ stackNumber: 1400, members: [1392, 1399, 1402] })
  })

  it('returns empty list for an empty body', () => {
    expect(parseStacks('')).toEqual([])
    expect(parseStacks('   ')).toEqual([])
  })

  it('returns empty list for a null body', () => {
    expect(parseStacks('null')).toEqual([])
  })

  it('returns empty list for a non-array response', () => {
    expect(parseStacks('{"number":1,"pull_requests":[]}')).toEqual([])
  })

  it('drops rows missing required fields', () => {
    const payload = JSON.stringify([
      { number: 10, pull_requests: [{ number: 1 }, { number: 2 }] },
      { pull_requests: [{ number: 3 }] }, // missing number — dropped
      { number: 20 }, // missing pull_requests — dropped
      { number: 30, pull_requests: [{ number: 4 }, { notANumber: true }] }, // partial row
    ])
    const result = parseStacks(payload)
    expect(result).toHaveLength(2)
    expect(result[0]).toMatchObject({ stackNumber: 10, members: [1, 2] })
    expect(result[1]).toMatchObject({ stackNumber: 30, members: [4] })
  })

  it('returns empty list for invalid JSON', () => {
    expect(parseStacks('not-json')).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// planStackLink
// ---------------------------------------------------------------------------

describe('planStackLink', () => {
  const stacks = parseStacks(THREE_DEEP_STACK)

  it('returns append when base is the top member and number is not in the stack', () => {
    // 1402 is the top member; linking 1403 above it → append
    const plan = planStackLink(stacks, { base: 1402, number: 1403, bottomBase: 'dev' })
    expect(plan).toEqual({ kind: 'append', stackNumber: 1400 })
  })

  it('returns noop when number is already a member of the base stack', () => {
    // 1399 and 1402 are both in stack 1400; linking 1402 above 1399 is already done
    const plan = planStackLink(stacks, { base: 1399, number: 1402, bottomBase: 'dev' })
    expect(plan).toEqual({ kind: 'noop' })
  })

  it('returns noop when number is the merged bottom member already in the stack', () => {
    // 1392 (merged) and 1399 are both in stack 1400
    const plan = planStackLink(stacks, { base: 1392, number: 1399, bottomBase: 'dev' })
    expect(plan).toEqual({ kind: 'noop' })
  })

  it('returns base-not-top when base is in a stack but not its top', () => {
    // 1399 is mid-stack, not the top (1402 is top)
    const plan = planStackLink(stacks, { base: 1399, number: 1403, bottomBase: 'dev' })
    expect(plan).toEqual({ kind: 'base-not-top', base: 1399 })
  })

  it('returns base-not-top for the merged bottom member that is not the top', () => {
    // 1392 is the merged bottom member, not the top
    const plan = planStackLink(stacks, { base: 1392, number: 1403, bottomBase: 'dev' })
    expect(plan).toEqual({ kind: 'base-not-top', base: 1392 })
  })

  it('returns pair when neither base nor number is in any stack', () => {
    const plan = planStackLink(stacks, { base: 999, number: 1000, bottomBase: 'dev' })
    expect(plan).toEqual({ kind: 'pair' })
  })

  it('returns pair when base is not in a stack even if number happens to be', () => {
    // 1402 is in a stack, but base 999 is not → pair
    const plan = planStackLink(stacks, { base: 999, number: 1402, bottomBase: 'dev' })
    expect(plan).toEqual({ kind: 'pair' })
  })

  it('returns pair when stacks list is empty', () => {
    const plan = planStackLink([], { base: 1402, number: 1403, bottomBase: 'dev' })
    expect(plan).toEqual({ kind: 'pair' })
  })
})

// ---------------------------------------------------------------------------
// linkStack via fake ghWrite
// ---------------------------------------------------------------------------

describe('linkStack', () => {
  const params = { number: 1403, base: 1402, bottomBase: 'my-branch', cwd: '/repo' }

  it('append: runs gh stack link <stack-number> <number> and audits applied', async () => {
    // The stacks read returns a three-deep stack with 1402 as the top member.
    const { ctx, request, calls, audit } = setup((_repo, argv) => {
      if (argv[0] === 'api') return ok(THREE_DEEP_STACK)
      return ok('')
    })
    const result = await linkStack(ctx, request, params)
    expect(result).toEqual({ kind: 'applied' })
    // First call is the stacks read; second is gh stack link
    expect(calls[0]).toEqual(['api', 'repos/o/a/stacks'])
    expect(calls[1]).toEqual(['stack', 'link', '1400', '1403'])
    // The merged bottom member (1392) is NOT named in the command
    expect(calls[1]).not.toContain('1392')
    expect(audit()).toMatchObject([{ action: 'observe-stack-link', number: 1403, base: 1402, result: 'applied', failure: null }])
  })

  it('noop: runs no stack link call, audits applied with call null, stores no failure', async () => {
    // number 1402 is already in the same stack as base 1399
    const paramsAlreadyLinked = { number: 1402, base: 1399, bottomBase: 'my-branch', cwd: '/repo' }
    const { ctx, request, calls, audit } = setup((_repo, argv) => {
      if (argv[0] === 'api') return ok(THREE_DEEP_STACK)
      return ok('')
    })
    const result = await linkStack(ctx, request, paramsAlreadyLinked)
    expect(result).toEqual({ kind: 'applied' })
    // Only the stacks read call; no stack link call
    expect(calls).toHaveLength(1)
    expect(calls[0]).toEqual(['api', 'repos/o/a/stacks'])
    expect(audit()).toMatchObject([{ result: 'applied', call: null, failure: null }])
  })

  it('base-not-top: runs no command, audits failed with message', async () => {
    // base 1399 is mid-stack; 1402 is the actual top
    const paramsBaseNotTop = { number: 1403, base: 1399, bottomBase: 'my-branch', cwd: '/repo' }
    const { ctx, request, calls, audit } = setup((_repo, argv) => {
      if (argv[0] === 'api') return ok(THREE_DEEP_STACK)
      return ok('')
    })
    const result = await linkStack(ctx, request, paramsBaseNotTop)
    expect(result).toMatchObject({ kind: 'base-not-top' })
    if (result.kind === 'base-not-top') expect(result.message).toContain('1399')
    // Only the stacks read; no stack link call
    expect(calls).toHaveLength(1)
    expect(audit()).toMatchObject([{ result: 'failed', call: null }])
  })

  it('pair: runs gh stack link --base <bottomBase> <base> <number> when neither is in a stack', async () => {
    const paramsNewPair = { number: 1403, base: 999, bottomBase: 'my-branch', cwd: '/repo' }
    const { ctx, request, calls, audit } = setup((_repo, argv) => {
      if (argv[0] === 'api') return ok(EMPTY_STACKS)
      return ok('')
    })
    const result = await linkStack(ctx, request, paramsNewPair)
    expect(result).toEqual({ kind: 'applied' })
    expect(calls[1]).toEqual(['stack', 'link', '--base', 'my-branch', '999', '1403'])
    expect(audit()).toMatchObject([{ result: 'applied' }])
  })

  it('failed stacks read returns write-failed and runs no stack link call', async () => {
    const { ctx, request, calls, audit } = setup(() => fail('server error'))
    const result = await linkStack(ctx, request, params)
    expect(result).toMatchObject({ kind: 'write-failed' })
    // Only the stacks read; no stack link call attempted
    expect(calls).toHaveLength(1)
    expect(audit()).toMatchObject([{ result: 'failed' }])
  })

  it('extension hint on stacks read maps to extension-missing', async () => {
    const { ctx, request } = setup((_repo, argv) => {
      if (argv[0] === 'api') return fail('available as an official extension')
      return ok('')
    })
    const result = await linkStack(ctx, request, params)
    expect(result).toMatchObject({ kind: 'extension-missing' })
  })

  it('extension hint on stack link call maps to extension-missing', async () => {
    const { ctx, request } = setup((_repo, argv) => {
      if (argv[0] === 'api') return ok(EMPTY_STACKS)
      return fail('available as an official extension')
    })
    const result = await linkStack(ctx, request, { ...params, base: 999 })
    expect(result).toMatchObject({ kind: 'extension-missing' })
  })
})
