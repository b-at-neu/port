import { describe, expect, it } from 'vitest'
import { resolvePhase } from '@/main/github/release-phase'
import type { BumpBranchInput, PhaseInput } from '@/types/release'

const BASE: PhaseInput = {
  moduleEnabled: true,
  production: 'main',
  versionSource: 'package',
  versionFiles: ['Cargo.toml'],
  bumpBranches: [],
  openReleasePr: null,
  lastClosedReleasePr: null,
  publishedTags: new Set(['v1.3.0']),
  tags: new Map(),
  integrationVersion: '1.4.0',
  productionVersion: '1.3.0',
  gatherEmpty: false,
}

const branch = (version: string, over: Partial<BumpBranchInput> = {}): BumpBranchInput => ({ name: `bump/v${version}`, oid: 'tip', merged: false, pr: null, ...over })

const CASES: readonly { name: string; input: Partial<PhaseInput>; kind: string; extra?: object }[] = [
  { name: 'a merged bump branch no longer counts as in flight', input: { bumpBranches: [branch('1.4.0', { merged: true })] }, kind: 'bumped' },
  { name: 'an unmerged bump branch waits', input: { bumpBranches: [branch('1.4.0')] }, kind: 'waiting-bump' },
  { name: 'two unmerged bump branches conflict', input: { bumpBranches: [branch('1.4.0'), branch('1.5.0')] }, kind: 'conflict' },
  { name: 'one merged and one open bump branch wait', input: { bumpBranches: [branch('1.4.0', { merged: true }), branch('1.5.0')] }, kind: 'waiting-bump', extra: { version: '1.5.0' } },
  { name: 'a merged release pull request with no tag is ready to publish untagged', input: { productionVersion: '1.4.0' }, kind: 'ready-to-publish', extra: { version: '1.4.0', tagged: null } },
  { name: 'a tag with no release is ready to publish at the tag', input: { productionVersion: '1.4.0', tags: new Map([['v1.4.0', 'abc']]) }, kind: 'ready-to-publish', extra: { version: '1.4.0', tagged: 'abc' } },
  { name: 'an old tag with no release creates no phase', input: { tags: new Map([['v1.2.0', 'abc']]) }, kind: 'bumped' },
]

describe('resolvePhase', () => {
  it.each(CASES)('$name', ({ input, kind, extra }) => {
    expect(resolvePhase({ ...BASE, ...input })).toMatchObject({ kind, ...extra })
  })
})
