import { describe, expect, it } from 'vitest'
import { withRepoTokens } from '@/main/pipeline/token-engine'
import { createInProcessEngine } from '@/main/worker/engine'
import type { TokenProvider } from '@/types/token'
import { engineCtx, readyEntry } from '../../../fixtures/watcher-harness'

const ENTRY = readyEntry('repo-1', '/repo', 'o/r')
const PARAMS = { repoId: ENTRY.id, repo: { owner: 'o', name: 'r' }, vocabulary: ENTRY.config.displayVocabulary, integration: 'dev', openHeads: false }

function provider(kind: 'signed-out' | 'forbidden'): TokenProvider {
  return { get: () => Promise.resolve({ ok: false, kind, message: `token: ${kind}` }) }
}

describe('withRepoTokens — a token that cannot be minted', () => {
  it.each([
    ['signed-out', 'unauthenticated'],
    ['forbidden', 'forbidden'],
  ] as const)('projects a %s first read as %s', async (kind, expected) => {
    const engine = withRepoTokens(createInProcessEngine(engineCtx()), provider(kind))

    const outcome = await engine.refreshGithub(PARAMS)
    const state = await engine.project({ repositories: [ENTRY] })

    expect(outcome).toMatchObject({ ok: false, failureKind: expected })
    expect(state.repositories[0]).toMatchObject({ ok: false, kind: expected, message: `token: ${kind}` })
  })

  it('replaces an earlier failure with the newest one', async () => {
    const inner = createInProcessEngine(engineCtx())

    await withRepoTokens(inner, provider('signed-out')).refreshGithub(PARAMS)
    await withRepoTokens(inner, provider('forbidden')).refreshGithub(PARAMS)
    const state = await inner.project({ repositories: [ENTRY] })

    expect(state.repositories[0]).toMatchObject({ ok: false, kind: 'forbidden' })
  })
})
