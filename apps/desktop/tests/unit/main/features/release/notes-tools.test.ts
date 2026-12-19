import { beforeEach, describe, expect, it, vi } from 'vitest'
import { releaseNotesTools } from '@/main/features/release/notes/tools'
import { releaseRunOf, releaseStatusOf } from '@/main/features/release/resolve'
import { readAtDefaultRef } from '@/main/repos/config/harness'
import { createTestContext } from '../../../support/context'
import { readyEntry } from '../../../support/repo-config'

vi.mock('@/main/features/release/resolve', () => ({ releaseRunOf: vi.fn(), releaseStatusOf: vi.fn() }))
vi.mock('@/main/repos/config/harness', () => ({ readAtDefaultRef: vi.fn() }))

type RunResult = Awaited<ReturnType<typeof releaseRunOf>>

const OUTCOMES: readonly { readonly name: string; readonly approve: boolean; readonly result: RunResult; readonly finished: boolean }[] = [
  { name: 'no approval', approve: false, result: { kind: 'published', url: 'https://example.test/r' } as RunResult, finished: false },
  { name: 'refused', approve: true, result: { kind: 'refused', message: 'moved' } as RunResult, finished: false },
  { name: 'failed', approve: true, result: { kind: 'failed', step: 'tag', stderr: 'boom' } as RunResult, finished: false },
  { name: 'opened', approve: true, result: { kind: 'opened' } as RunResult, finished: false },
  { name: 'published', approve: true, result: { kind: 'published', url: 'https://example.test/r' } as RunResult, finished: true },
]

beforeEach(() => {
  vi.mocked(releaseRunOf).mockReset()
  vi.mocked(releaseStatusOf).mockResolvedValue({
    ok: true,
    status: { phase: { kind: 'ready-to-publish', version: 'v1.0.0' }, notesGuide: 'docs/RELEASE.md', sinceTag: 'v0.9.0', production: 'main', entries: [] },
  } as never)
  vi.mocked(readAtDefaultRef).mockResolvedValue({ ok: true, text: 'guide' } as never)
})

describe('releaseNotesTools finished', () => {
  it('is false before any call', () => {
    const toolset = releaseNotesTools(createTestContext({ repositories: [readyEntry()] }), readyEntry())
    expect(toolset.finished?.()).toBe(false)
  })

  it.each(OUTCOMES)('after a publish attempt with $name it is $finished', async ({ approve, result, finished }) => {
    vi.mocked(releaseRunOf).mockResolvedValue(result)
    const entry = readyEntry()
    const toolset = releaseNotesTools(createTestContext({ repositories: [entry] }), entry)
    const read = toolset.tools.find((tool) => tool.name === 'read_release')
    const propose = toolset.tools.find((tool) => tool.name === 'propose_release_notes')
    await read?.handler({})
    if (approve) toolset.onApproved?.({ card: { kind: 'release-notes', input: { notes: 'Notes' } }, overruled: false })
    await propose?.handler({ notes: 'Notes' })
    expect(toolset.finished?.()).toBe(finished)
  })
})
