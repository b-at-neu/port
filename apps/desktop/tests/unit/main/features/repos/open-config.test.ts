import { describe, expect, it } from 'vitest'
import { pathOps } from '@/main/platform/paths'
import type { OpenConfigResult } from '@/types/adoption'
import type { RepoId } from '@/utils/repos'
import { callAction, createTestContext } from '../../../../support/context'
import { readyEntry } from '../../../../support/repo-config'

const ID = 'repo-a' as RepoId
const CONFIG = pathOps.join('/repo', '.claude', 'port.config.json')

async function scenario(options: { readonly file: boolean; readonly openResult?: string; readonly id?: RepoId }) {
  const opened: string[] = []
  const ctx = createTestContext({
    repositories: [readyEntry()],
    platform: {
      openPath: (path) => {
        opened.push(path)
        return Promise.resolve(options.openResult ?? '')
      },
    },
  })
  if (options.file) await ctx.fs.writeText(CONFIG, '{}')
  const result: OpenConfigResult = await callAction(ctx, 'repos.openConfig', { id: options.id ?? ID })
  return { result, opened }
}

describe('repos.openConfig', () => {
  it('refuses an id that is not registered and opens nothing', async () => {
    const { result, opened } = await scenario({ file: true, id: 'other' as RepoId })
    expect(result).toEqual({ ok: false, kind: 'not-registered' })
    expect(opened).toEqual([])
  })

  it('reports a missing config file and opens nothing', async () => {
    const { result, opened } = await scenario({ file: false })
    expect(result).toEqual({ ok: false, kind: 'missing', path: CONFIG })
    expect(opened).toEqual([])
  })

  it("reports the system's error text when the file will not open", async () => {
    const { result } = await scenario({ file: true, openResult: 'no application' })
    expect(result).toEqual({ ok: false, kind: 'open-failed', message: 'no application' })
  })

  it("opens the registered repository's own config file", async () => {
    const { result, opened } = await scenario({ file: true })
    expect(result).toEqual({ ok: true, path: CONFIG })
    expect(opened).toEqual([CONFIG])
  })
})
